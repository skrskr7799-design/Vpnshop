import type { IconName } from "./icons";
import type { ComponentType } from "react";

export type DeckLink = { path: string; label: string; icon: IconName | ComponentType<{ size?: number }>; quickLabel?: string };
export type DeckGroup = { title: string; links: readonly DeckLink[] };
export type DeckCloseReason = "toggle" | "backdrop" | "escape" | "gesture" | "route" | "desktop";

/** Only accept caller-authorized links. Do not manufacture missing destinations. */
export function deckNavigation(groups: readonly DeckGroup[], quickPaths: readonly string[], pathname: string) {
  const seen = new Set<string>();
  const visible = groups.flatMap(group => {
    const links = group.links.filter(link => {
      if (seen.has(link.path)) return false;
      seen.add(link.path);
      return true;
    });
    return links.length ? [{ ...group, links }] : [];
  });
  const links = visible.flatMap(group => group.links);
  const quick = [...new Set(quickPaths)].slice(0, 3).flatMap(path => links.filter(link => link.path === path));
  // Home is exact, nested sections match at a segment boundary, longest route wins.
  const path = pathname.split(/[?#]/)[0]!.replace(/\/+$/, "") || "/";
  const active = links.filter(link => {
    const route = link.path.replace(/\/+$/, "") || "/";
    return route === path || (route !== "/" && route !== "/account" && path.startsWith(route + "/"));
  }).sort((a,b) => b.path.length-a.path.length)[0];
  return { groups: visible, quick, active, overflowActive: Boolean(active && !quick.some(link=>link.path===active.path)) };
}
