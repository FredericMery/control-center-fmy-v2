import Foundation
import EventKit
import WebKit
import UIKit

@MainActor
final class CalendarBridge: NSObject, WKScriptMessageHandlerWithReply {
    private let store = EKEventStore()
    private let trustedHost: String
    weak var webView: WKWebView?
    private var writePending = false
    private var permissionPending = false
    private var observers: [NSObjectProtocol] = []
    private let iso: ISO8601DateFormatter = {
        let f = ISO8601DateFormatter()
        f.formatOptions = [.withInternetDateTime, .withFractionalSeconds]
        return f
    }()
    private let basicISO = ISO8601DateFormatter()
    private struct Failure: LocalizedError {
        let message: String
        var errorDescription: String? { message }
    }
    init(trustedHost: String) { self.trustedHost = trustedHost }
    func startObserving() {
        guard observers.isEmpty else { return }
        for name in [Notification.Name.EKEventStoreChanged, UIApplication.didBecomeActiveNotification] {
            let observer = NotificationCenter.default.addObserver(forName: name, object: nil, queue: .main) { [weak self] _ in
                Task { @MainActor in
                    guard let self, let view = self.webView, view.url?.host == self.trustedHost else { return }
                    view.evaluateJavaScript("window.dispatchEvent(new Event('hplus-calendar-changed'))", completionHandler: nil)
                }
            }
            observers.append(observer)
        }
    }
    func stopObserving() {
        for observer in observers { NotificationCenter.default.removeObserver(observer) }
        observers.removeAll()
    }
    private var authorized: Bool { EKEventStore.authorizationStatus(for: .event) == .fullAccess }
    private func key(_ cal: EKCalendar) -> String { "iphone:" + cal.calendarIdentifier }
    private func parse(_ raw: Any?) -> Date? {
        guard let value = raw as? String else { return nil }
        return iso.date(from: value) ?? basicISO.date(from: value)
    }
    private func date(_ d: Date) -> String { iso.string(from: d) }
    private func version(_ e: EKEvent) -> String {
        [e.lastModifiedDate.map(date) ?? "", date(e.startDate), date(e.endDate), e.title ?? "", e.calendar.calendarIdentifier].joined(separator: "|")
    }
    private func canEdit(_ e: EKEvent) -> Bool {
        guard let cal = e.calendar, cal.allowsContentModifications else { return false }
        // Invitations and recurrence need a dedicated workflow; don't modify them silently.
        return !e.isAllDay && !e.hasRecurrenceRules && !e.isDetached && !e.hasAttendees && (e.organizer == nil || e.organizer?.isCurrentUser == true)
    }
    private func serialize(_ e: EKEvent) -> [String: Any]? {
        guard let cal = e.calendar, let id = e.eventIdentifier, let start = e.startDate, let end = e.endDate else { return nil }
        return [
            "id": key(cal) + ":" + id, "calendarKey": key(cal), "remoteId": id, "version": version(e),
            "title": e.title ?? "Sans titre", "start": date(start), "end": date(end), "allDay": e.isAllDay,
            "blocking": e.availability != .free, "location": e.location ?? "", "description": e.notes ?? "",
            "editable": canEdit(e), "provider": "iphone"
        ]
    }
    private func catalog() -> [[String: Any]] {
        guard authorized else { return [] }
        let preferred = store.defaultCalendarForNewEvents?.calendarIdentifier
        return store.calendars(for: .event).map { cal in
            ["key": key(cal), "sourceId": NSNull(), "calendarId": cal.calendarIdentifier, "provider": "iphone",
             "label": cal.title + " · " + cal.source.title, "writable": cal.allowsContentModifications,
             "primary": cal.calendarIdentifier == preferred]
        }
    }
    private func read(_ body: [String: Any]) throws -> [String: Any] {
        let calendars = catalog()
        let defaultKey = authorized ? store.defaultCalendarForNewEvents.map(key) : nil
        var events: [[String: Any]] = []
        var warnings: [String] = []
        if !authorized { warnings.append("Autorise l’accès complet à Calendrier pour consulter les rendez-vous de l’iPhone.") }
        if authorized && (body["start"] != nil || body["end"] != nil) {
            guard let start = parse(body["start"]), let end = parse(body["end"]), start < end,
                  end.timeIntervalSince(start) <= 93 * 86400 else { throw Failure(message: "Période invalide.") }
            let predicate = store.predicateForEvents(withStart: start, end: end, calendars: nil)
            let found = store.events(matching: predicate).filter { $0.status != .canceled }
            if found.count > 10000 { warnings.append("Période trop volumineuse ; disponibilité incomplète.") }
            events = found.prefix(10000).compactMap(serialize)
        }
        return ["calendars": calendars, "events": events, "warnings": warnings,
                "timezone": TimeZone.current.identifier, "checkedAt": date(Date()),
                "native": ["available": true, "authorized": authorized, "systemDefault": defaultKey.map { $0 as Any } ?? NSNull()]]
    }
    private func confirmation(_ title: String, _ detail: String, destructive: Bool = false) async -> Bool {
        guard let root = webView?.window?.rootViewController else { return false }
        var presenter = root
        while let presented = presenter.presentedViewController { presenter = presented }
        guard !(presenter is UIAlertController) else { return false }
        return await withCheckedContinuation { continuation in
            let alert = UIAlertController(title: title, message: detail, preferredStyle: .alert)
            alert.addAction(UIAlertAction(title: "Annuler", style: .cancel) { _ in continuation.resume(returning: false) })
            alert.addAction(UIAlertAction(title: destructive ? "Supprimer" : "Confirmer", style: destructive ? .destructive : .default) { _ in continuation.resume(returning: true) })
            presenter.present(alert, animated: true)
        }
    }
    private func mutate(_ body: [String: Any]) async throws -> [String: Any] {
        guard authorized else { throw Failure(message: "Autorisation Calendrier requise.") }
        guard !writePending else { throw Failure(message: "Une action Calendrier est déjà en cours.") }
        writePending = true
        defer { writePending = false }
        guard let action = body["action"] as? String, ["create", "update", "delete"].contains(action) else { throw Failure(message: "Action inconnue.") }
        let draft = body["draft"] as? [String: Any] ?? [:]
        let event: EKEvent
        let cal: EKCalendar
        let originalVersion: String?
        if action == "create" {
            guard let requested = draft["calendarKey"] as? String,
                  let target = store.calendars(for: .event).first(where: { key($0) == requested }),
                  target.allowsContentModifications else { throw Failure(message: "Calendrier non modifiable.") }
            event = EKEvent(eventStore: store); event.calendar = target; cal = target; originalVersion = nil
        } else {
            guard let remoteId = body["remoteId"] as? String, let found = store.event(withIdentifier: remoteId),
                  let calendar = found.calendar, key(calendar) == body["calendarKey"] as? String,
                  canEdit(found), let expected = body["version"] as? String, expected == version(found)
            else { throw Failure(message: "Le rendez-vous est introuvable, a changé ou est en lecture seule. Actualise ton agenda.") }
            event = found; cal = calendar; originalVersion = expected
        }
        if action == "delete" {
            guard await confirmation("Supprimer le rendez-vous ?", (event.title ?? "Sans titre") + "\n" + cal.title, destructive: true) else { throw Failure(message: "Suppression annulée.") }
            guard authorized, let current = store.event(withIdentifier: event.eventIdentifier), canEdit(current), version(current) == originalVersion else { throw Failure(message: "Le rendez-vous a changé. Actualise ton agenda.") }
            try store.remove(current, span: .thisEvent, commit: true)
            return ["event": NSNull()]
        }
        guard let rawTitle = draft["title"] as? String, !rawTitle.trimmingCharacters(in: .whitespacesAndNewlines).isEmpty,
              rawTitle.count <= 200, let start = parse(draft["start"]), let end = parse(draft["end"]),
              start < end, end.timeIntervalSince(start) <= 7 * 86400, draft["calendarKey"] as? String == key(cal)
        else { throw Failure(message: "Titre, calendrier ou dates invalides.") }
        let conflictPredicate = store.predicateForEvents(withStart: start, end: end, calendars: nil)
        let conflicts = store.events(matching: conflictPredicate).filter {
            $0.eventIdentifier != event.eventIdentifier && $0.status != .canceled && $0.availability != .free && $0.startDate < end && $0.endDate > start
        }.count
        let formatter = DateFormatter(); formatter.dateStyle = .medium; formatter.timeStyle = .short; formatter.locale = Locale(identifier: "fr_FR")
        let detail = rawTitle + "\n" + formatter.string(from: start) + " – " + formatter.string(from: end) + "\n" + cal.title + (conflicts > 0 ? "\nAttention : \(conflicts) rendez-vous se chevauchent." : "")
        guard await confirmation(action == "create" ? "Ajouter au calendrier ?" : "Modifier le rendez-vous ?", detail) else { throw Failure(message: "Action annulée.") }
        guard authorized else { throw Failure(message: "Autorisation révoquée.") }
        let target: EKEvent
        if action == "update" {
            guard let current = store.event(withIdentifier: event.eventIdentifier), canEdit(current), version(current) == originalVersion else { throw Failure(message: "Le rendez-vous a changé. Actualise ton agenda.") }
            target = current
        } else { target = event }
        target.title = rawTitle.trimmingCharacters(in: .whitespacesAndNewlines)
        target.startDate = start; target.endDate = end
        target.location = String((draft["location"] as? String ?? "").prefix(500))
        // Preserve external notes on modification.
        if action == "create" { target.notes = String((draft["description"] as? String ?? "").prefix(4000)) }
        try store.save(target, span: .thisEvent, commit: true)
        return ["event": serialize(target).map { $0 as Any } ?? NSNull()]
    }
    func userContentController(_ userContentController: WKUserContentController, didReceive message: WKScriptMessage, replyHandler: @escaping (Any?, String?) -> Void) {
        let frame = message.frameInfo
        guard frame.isMainFrame, let origin = frame.request.url, origin.scheme == "https", origin.host == trustedHost,
              (origin.port == nil || origin.port == 443), let currentURL = webView?.url, currentURL.host == trustedHost,
              currentURL.scheme == "https", currentURL.path.hasPrefix("/dashboard/agenda"),
              let body = message.body as? [String: Any], let method = body["method"] as? String
        else { replyHandler(nil, "Accès au calendrier refusé."); return }
        Task { @MainActor in
            do {
                switch method {
                case "authorize":
                    guard !permissionPending else { throw Failure(message: "Une autorisation est déjà en cours.") }
                    permissionPending = true
                    defer { permissionPending = false }
                    if !authorized { _ = try await store.requestFullAccessToEvents() }
                    replyHandler(try read([:]), nil)
                case "read":
                    replyHandler(try read(body), nil)
                case "mutate":
                    replyHandler(try await mutate(body), nil)
                default:
                    replyHandler(nil, "Méthode non autorisée.")
                }
            } catch let error as Failure {
                replyHandler(nil, error.message)
            } catch {
                replyHandler(nil, "Calendrier iOS n’a pas pu terminer cette action. Vérifie les autorisations et réessaie.")
            }
        }
    }
}
