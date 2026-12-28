"use client";

import Link from "next/link";
import { useNotificationStore } from "@/store/notificationStore";
import { useAuthStore } from "@/store/authStore";

export default function NotificationBell() {
  const userId = useAuthStore(state => state.user?.id);
  const accountId = useNotificationStore(state => state.accountId);
  const unreadCount = useNotificationStore(state => state.unreadCount);
  const count = userId && userId === accountId ? unreadCount : 0;
  return (
    <Link href="/dashboard/notifications" className="relative grid h-10 w-10 shrink-0 place-items-center rounded-xl border border-[#8eacd135] bg-[#8eacd110] text-[#a9c8ee]"
      aria-label={`Notifications : ${count} non lues`}>
      <svg aria-hidden="true" className="h-5 w-5" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="1.5" strokeLinecap="round" strokeLinejoin="round"><path d="M18 8a6 6 0 0 0-12 0c0 7-3 7-3 9h18c0-2-3-2-3-9M10 21h4" /></svg>
      {count > 0 && <span className="absolute -right-1 -top-1 min-w-5 rounded-full border-2 border-[#111620] bg-[#a7bdeb] px-1 text-center text-[10px] font-bold text-[#172131]">{count > 99 ? "99+" : count}</span>}
    </Link>
  );
}
