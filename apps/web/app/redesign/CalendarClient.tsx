"use client";

import { useEffect, useMemo, useState } from "react";
import Link from "next/link";
import { ChevronLeft, ChevronRight, Clock3, Plus } from "lucide-react";
import { readAllPostPages } from "../lib/dashboard";
import RedesignShell from "./Shell";
import { API_BASE, jsonRequest, readApi } from "./api";
import { formatScheduledDate, getPostTitle, normalizeStatus, parseDate, toYearMonth } from "./types";
import type { ConnectedAccount, DashboardPost, DashboardPostsResponse, SubscriptionTier, UserProfile } from "../lib/types";
import {
  getLinkedInAccountAccessById,
  LINKEDIN_ACCESS_EXPIRED_MESSAGE,
} from "./linkedinAccess";

function monthCells(date: Date) {
  const first = new Date(date.getFullYear(), date.getMonth(), 1);
  const start = new Date(first);
  start.setDate(1 - first.getDay());
  const weeks = Math.ceil((first.getDay() + new Date(date.getFullYear(), date.getMonth() + 1, 0).getDate()) / 7);
  return Array.from({ length: weeks * 7 }, (_, index) => {
    const cell = new Date(start);
    cell.setDate(start.getDate() + index);
    return { date: cell, inMonth: cell.getMonth() === date.getMonth() };
  });
}

function dayKey(date: Date) {
  return `${date.getFullYear()}-${String(date.getMonth() + 1).padStart(2, "0")}-${String(date.getDate()).padStart(2, "0")}`;
}

function calendarDate(post: DashboardPost) {
  return parseDate(post.scheduledAt ?? post.updatedAt ?? post.createdAt);
}

function dotClass(status?: string) {
  const normalized = normalizeStatus(status).toLowerCase();
  return `mq-calendar-dot-${normalized}`;
}

function postLabel(post: DashboardPost) {
  return post.title?.trim() || getPostTitle(post.content);
}

export default function CalendarRedesignClient({
  user,
  connectedAccounts,
  primaryAccountId,
  subscription,
}: {
  user: UserProfile;
  connectedAccounts: ConnectedAccount[];
  primaryAccountId?: string;
  subscription?: SubscriptionTier | null;
}) {
  const [selectedAccountId, setSelectedAccountId] = useState(primaryAccountId ?? connectedAccounts[0]?.id);
  const [cursor, setCursor] = useState(() => new Date());
  const [view, setView] = useState<"month" | "week">("month");
  const [refreshVersion, setRefreshVersion] = useState(0);
  const [completedLoad, setCompletedLoad] = useState<{ key: string; posts: DashboardPost[] } | null>(null);
  const [error, setError] = useState<string | null>(null);
  const [message, setMessage] = useState<string | null>(null);
  const month = toYearMonth(cursor);
  const loadKey = `${selectedAccountId ?? ""}/${month}/${refreshVersion}`;
  const posts = useMemo(() => completedLoad?.key === loadKey ? completedLoad.posts : [], [completedLoad, loadKey]);
  const isLoading = Boolean(selectedAccountId && completedLoad?.key !== loadKey);

  useEffect(() => {
    if (!selectedAccountId) return;

    const controller = new AbortController();
    const { signal } = controller;
    const readPosts = (filters: Record<string, string>) => readAllPostPages((page) => {
      signal.throwIfAborted();
      const query = new URLSearchParams({ connectedAccount: selectedAccountId, ...filters, page: String(page) });
      return readApi<DashboardPostsResponse>(`${API_BASE}/posts?${query}`, { signal });
    });

    // The API's `month` filter matches `updatedAt`, but the calendar places a
    // scheduled post on its `scheduledAt` day. Read every scheduled post too,
    // then keep the posts whose calendar day falls in this month.
    void Promise.all([readPosts({ month }), readPosts({ status: "SCHEDULED" })])
      .then(([monthPosts, scheduledPosts]) => {
        if (signal.aborted) return;
        const byId = new Map<string, DashboardPost>();
        for (const post of [...monthPosts, ...scheduledPosts]) byId.set(post._id, post);
        const inMonth = [...byId.values()].filter((post) => {
          const date = calendarDate(post);
          return date ? toYearMonth(date) === month : false;
        });
        setCompletedLoad({ key: loadKey, posts: inMonth });
        setError(null);
      })
      .catch((reason) => {
        if (signal.aborted) return;
        setCompletedLoad({ key: loadKey, posts: [] });
        setError(reason instanceof Error ? reason.message : "Unable to load calendar posts.");
      });

    return () => controller.abort();
  }, [loadKey, month, selectedAccountId]);

  const cells = useMemo(() => monthCells(cursor), [cursor]);
  const postsByDay = useMemo(() => {
    const grouped = new Map<string, DashboardPost[]>();
    for (const post of posts) {
      const date = calendarDate(post);
      if (!date) continue;
      const key = dayKey(date);
      grouped.set(key, [...(grouped.get(key) ?? []), post]);
    }
    return grouped;
  }, [posts]);
  const upcoming = useMemo(() => posts.filter((post) => normalizeStatus(post.status) === "SCHEDULED").sort((a, b) => (parseDate(a.scheduledAt)?.getTime() ?? 0) - (parseDate(b.scheduledAt)?.getTime() ?? 0)), [posts]);

  const monthList = useMemo(() => posts.filter((post) => post._id && calendarDate(post)).sort((a, b) => (calendarDate(a)?.getTime() ?? 0) - (calendarDate(b)?.getTime() ?? 0)), [posts]);

  function shiftMonth(amount: number) {
    setCursor((current) => new Date(current.getFullYear(), current.getMonth() + amount, 1));
  }

  async function movePost(post: DashboardPost, date: Date) {
    if (!post._id) return;
    if (!getLinkedInAccountAccessById(post.connectedAccount, connectedAccounts)?.isUsable) {
      setError(LINKEDIN_ACCESS_EXPIRED_MESSAGE);
      return;
    }
    const current = parseDate(post.scheduledAt);
    const scheduledTime = new Date(date.getFullYear(), date.getMonth(), date.getDate(), current?.getHours() ?? 9, current?.getMinutes() ?? 0);
    try {
      await readApi(`${API_BASE}/posts/${post._id}/schedule`, jsonRequest({ scheduledAt: scheduledTime.toISOString() }, { method: "POST" }));
      setMessage(`Moved “${postLabel(post)}” to ${scheduledTime.toLocaleDateString(undefined, { month: "short", day: "numeric" })}.`);
      setRefreshVersion((version) => version + 1);
    } catch (reason) {
      setError(reason instanceof Error ? reason.message : "Unable to reschedule post.");
    }
  }

  function monthStepper(className: string, format: Intl.DateTimeFormatOptions) {
    return (
      <div className={className}>
        <button type="button" className="mq-icon-button" onClick={() => shiftMonth(-1)} aria-label="Previous month"><ChevronLeft size={15} /></button>
        <strong>{cursor.toLocaleDateString(undefined, format)}</strong>
        <button type="button" className="mq-icon-button" onClick={() => shiftMonth(1)} aria-label="Next month"><ChevronRight size={15} /></button>
      </div>
    );
  }

  return (
    <RedesignShell
      user={user}
      accounts={connectedAccounts}
      selectedAccountId={selectedAccountId}
      onSelectAccount={setSelectedAccountId}
      subscription={subscription}
      active="calendar"
      title="Calendar"
      topbarExtra={monthStepper("mq-calendar-top-controls mq-calendar-stepper-desktop", { month: "long", year: "numeric" })}
    >
      <div className="mq-page-heading mq-page-heading-compact"><div><span className="mq-eyebrow">Scheduling queue</span><h1 className="mq-h1-dup">{cursor.toLocaleDateString(undefined, { month: "long", year: "numeric" })}</h1><p>Drag a post to a new day or open it to edit the draft.</p></div><Link href="/posts/new" className="mq-primary-button"><Plus size={16} /> New post</Link></div>
      {error ? <div className="mq-alert mq-alert-error">{error}</div> : null}
      {message ? <div className="mq-alert mq-alert-success">{message}</div> : null}

      <div className="mq-calendar-toolbar">{monthStepper("mq-calendar-top-controls mq-calendar-stepper-mobile", { month: "short", year: "numeric" })}<div className="mq-calendar-legend"><span><i className="mq-calendar-dot-scheduled" /> Scheduled</span><span><i className="mq-calendar-dot-published" /> Published</span><span><i className="mq-calendar-dot-draft" /> Draft</span></div><div className="mq-segmented mq-segmented-small"><button type="button" className={view === "month" ? "is-active" : ""} onClick={() => setView("month")}>Month</button><button type="button" className={view === "week" ? "is-active" : ""} onClick={() => setView("week")}>Week</button></div></div>

      {view === "month" ? (
        <>
        <div className="mq-card mq-calendar-card">
          <div className="mq-calendar-weekdays">{["Sun", "Mon", "Tue", "Wed", "Thu", "Fri", "Sat"].map((day) => <span key={day}>{day}</span>)}</div>
          <div className="mq-calendar-grid">
            {cells.map(({ date, inMonth }) => {
              const items = postsByDay.get(dayKey(date)) ?? [];
              const isToday = dayKey(date) === dayKey(new Date());
              return (
                <div key={dayKey(date)} className={`mq-calendar-cell ${inMonth ? "" : "is-muted"} ${isToday ? "is-today" : ""}`} onDragOver={(event) => event.preventDefault()} onDrop={(event) => { const postId = event.dataTransfer.getData("text/plain"); const post = posts.find((item) => item._id === postId); if (post) void movePost(post, date); }}>
                  <span className="mq-calendar-day">{date.getDate()}</span>
                  <div className="mq-calendar-events">
                    {items.slice(0, 3).map((post) => {
                      const canReschedule = getLinkedInAccountAccessById(post.connectedAccount, connectedAccounts)?.isUsable === true;
                      const label = postLabel(post);
                      return <Link key={post._id} href={`/posts/${post._id}/edit`} draggable={canReschedule} onDragStart={(event) => { if (canReschedule) event.dataTransfer.setData("text/plain", post._id); }} className="mq-calendar-event" aria-label={label} title={canReschedule ? label : `${label} — ${LINKEDIN_ACCESS_EXPIRED_MESSAGE}`}><i className={dotClass(post.status)} /><span>{label}</span></Link>;
                    })}
                  </div>
                </div>
              );
            })}
          </div>
        </div>
        {monthList.length ? (
          <div className="mq-card mq-agenda-card mq-calendar-month-list">
            <div className="mq-card-heading"><span className="mq-title">This month</span><span className="mq-mono">{monthList.length} {monthList.length === 1 ? "post" : "posts"}</span></div>
            {monthList.map((post) => <Link key={post._id} href={`/posts/${post._id}/edit`} className="mq-agenda-row"><span className="mq-agenda-dot"><i className={dotClass(post.status)} /></span><span className="mq-row-copy"><strong>{postLabel(post)}</strong><small>{formatScheduledDate(post.scheduledAt ?? post.updatedAt ?? post.createdAt)}</small></span></Link>)}
          </div>
        ) : null}
        </>
      ) : (
        <div className="mq-card mq-agenda-card">
          <div className="mq-card-heading"><span className="mq-title">Upcoming agenda</span><span className="mq-mono">{upcoming.length} scheduled</span></div>
          {isLoading ? <p className="mq-empty">Loading agenda…</p> : null}
          {!isLoading && !upcoming.length ? <p className="mq-empty">No scheduled posts in this month.</p> : null}
          {upcoming.map((post) => {
            const canReschedule = getLinkedInAccountAccessById(post.connectedAccount, connectedAccounts)?.isUsable === true;
            return <div key={post._id} className="mq-agenda-row" draggable={canReschedule} onDragStart={(event) => { if (canReschedule) event.dataTransfer.setData("text/plain", post._id); }} title={canReschedule ? undefined : LINKEDIN_ACCESS_EXPIRED_MESSAGE}><span className="mq-agenda-dot"><i className={dotClass(post.status)} /></span><span className="mq-row-copy"><strong>{postLabel(post)}</strong><small><Clock3 size={13} /> {formatScheduledDate(post.scheduledAt)}</small></span><Link href={`/posts/${post._id}/edit`} className="mq-secondary-button mq-button-small">Edit</Link></div>;
          })}
        </div>
      )}
    </RedesignShell>
  );
}
