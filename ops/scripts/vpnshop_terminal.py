"""MZT Control presentation only. Bundled into the source-free launcher.

No Docker, secrets, configuration writes or lifecycle operations live here.
A selected menu key is returned to the existing command dispatcher.
"""
from dataclasses import dataclass
import os
import shutil
import sys
import textwrap
import unicodedata


@dataclass(frozen=True)
class MenuEntry:
    key: str
    title: str
    detail: str = ""
    group: str = ""
    badge: str = ""


def terminal_text(value):
    """Never interpret control sequences from installation metadata."""
    return "".join(ch if ch.isprintable() else "?" for ch in str(value))


def display_width(value):
    return sum(0 if unicodedata.combining(ch) else 2 if unicodedata.east_asian_width(ch) in ("W", "F") else 1
               for ch in value)


def clip_text(value, width):
    value = terminal_text(value)
    if display_width(value) <= width:
        return value
    result, used = [], 0
    for ch in value:
        size = display_width(ch)
        if used + size > max(0, width - 1):
            break
        result.append(ch)
        used += size
    return "".join(result) + ("…" if width else "")


class TerminalUI:
    """Frame-free, role-aware menus with a conservative line-mode fallback."""
    def __init__(self, *, plain=False):
        self.plain = plain

    def rich(self):
        if self.plain or "NO_COLOR" in os.environ or os.environ.get("VPNSHOP_PLAIN") == "1":
            return False
        if os.environ.get("TERM", "dumb") == "dumb" or not sys.stdin.isatty() or not sys.stdout.isatty():
            return False
        try:
            size = os.get_terminal_size(sys.stdout.fileno())
            return size.columns >= 44 and size.lines >= 13
        except (AttributeError, OSError, ValueError):
            return False

    def record(self, label, value):
        # Keep pipelines, redirected output, NO_COLOR and unsupported terminals
        # byte-compatible with the original line-oriented reports.
        if not self.rich():
            return f"{label:<24} {value}"
        try:
            width = max(44, min(120, os.get_terminal_size(sys.stdout.fileno()).columns))
        except (AttributeError, OSError, ValueError):
            return f"{label:<24} {value}"
        label, value = terminal_text(label), terminal_text(value)
        if width >= 70 and display_width(label) <= 24:
            prefix = f"{label:<24} "
            lines = textwrap.wrap(value, width=width-25, break_long_words=True, break_on_hyphens=False) or [""]
            return "\033[2m" + prefix + "\033[0m" + ("\n" + " "*25).join(lines)
        lines = textwrap.fill(value, width=width-2, initial_indent="  ", subsequent_indent="  ")
        return "\033[2m" + label + "\033[0m\n" + lines

    def line(self, title, meta, entries, hint):
        width = max(24, min(100, shutil.get_terminal_size((80, 24)).columns or 80))
        print("\n" + textwrap.fill("MZT CONTROL  /  " + terminal_text(title).upper(), width=width), flush=True)
        for item in meta:
            print(textwrap.fill(terminal_text(item), width=width), flush=True)
        group = None
        for entry in entries:
            if entry.group != group:
                group = entry.group
                print("\n" + terminal_text(group).upper(), flush=True)
            prefix = f"  {entry.key}  "
            caption = terminal_text(entry.title) + (f"  [{terminal_text(entry.badge)}]" if entry.badge else "")
            print(textwrap.fill(caption, width=width, initial_indent=prefix,
                                subsequent_indent="     "), flush=True)
            if entry.detail:
                print(textwrap.fill(terminal_text(entry.detail), width=width, initial_indent="     ",
                                    subsequent_indent="     "), flush=True)
        if hint:
            print("\n" + textwrap.fill(terminal_text(hint), width=width), flush=True)

    def choose(self, title, meta, entries, hint, read, prompt, *, default=None, escape=None):
        entries = tuple(entries)
        if not entries:
            raise ValueError("No selectable menu entries")
        if self.rich():
            try:
                import curses
            except ImportError:
                pass
            else:
                try:
                    return curses.wrapper(self._screen, curses, title, meta, entries, hint, default, escape)
                except curses.error:
                    # No choice has been executed. On unsupported terminfo or
                    # a resized terminal, use the ordinary letter + Enter path.
                    pass
        self.line(title, meta, entries, hint)
        return read(prompt)

    @staticmethod
    def _screen(screen, curses, title, meta, entries, hint, default, escape):
        screen.keypad(True)
        # A hidden cursor is a cosmetic feature only.
        try:
            curses.curs_set(0)
        except curses.error:
            pass
        colors = {"title": curses.A_BOLD, "active": curses.A_BOLD | curses.A_REVERSE,
                  "muted": curses.A_DIM, "normal": curses.A_NORMAL}
        if curses.has_colors():
            try:
                curses.start_color()
                curses.use_default_colors()
                # xterm-256 approximates the shop's lavender without depending
                # on truecolor. Never override the user's terminal background.
                purple = 183 if curses.COLORS >= 256 else curses.COLOR_MAGENTA
                curses.init_pair(1, purple, -1)
                colors["title"] = curses.color_pair(1) | curses.A_BOLD
                colors["active"] = curses.color_pair(1) | curses.A_BOLD
            except curses.error:
                pass

        selected = next((i for i,e in enumerate(entries) if e.key == default), 0)
        shortcuts = {entry.key: i for i,entry in enumerate(entries)}
        first = 0
        while True:
            height, width = screen.getmaxyx()
            if height < 13 or width < 44:
                raise curses.error("Terminal too small for menu")
            right = width - 2

            def put(y, x, value, style="normal", limit=None):
                if 0 <= y < height - 1 and x < right:
                    screen.addstr(y, x, clip_text(value, min(right-x, limit) if limit is not None else right-x), colors[style])

            screen.erase()
            put(1, 2, "MZT CONTROL", "title")
            put(1, 17, "/  " + title.upper(), "muted")
            row = 3
            for item in meta[:3]:
                put(row, 2, item, "muted")
                row += 1
            row += 1
            bottom = height - 4
            # At wide sizes show descriptions and section labels. At short
            # sizes retain a scrollable single row per action.
            split = width >= 78
            detailed = height >= 25 and not split
            start_row = row
            divider = min(44,width//2+2)
            capacity = max(1, (bottom - row) // (2 if detailed else 1))
            first = min(first, selected)
            first = max(first, selected - capacity + 1)
            stop = min(len(entries), first + capacity)
            for i in range(first, stop):
                entry = entries[i]
                lead = "›" if selected == i else " "
                caption = f"{lead} {entry.key:>2}  {entry.title}"
                if entry.badge:
                    caption += "  ·  " + entry.badge
                put(row, 2, caption, "active" if selected == i else "normal", divider-5 if split else None)
                row += 1
                if detailed:
                    detail = entry.group + (" / " if entry.group and entry.detail else "") + entry.detail
                    put(row, 9, detail, "muted")
                    row += 1
            chosen=entries[selected]
            if split:
                # Context column rather than boxes, lines or duplicate chrome.
                x=divider+2
                panel_width=right-x
                put(start_row,x,chosen.group.upper(),"title")
                put(start_row+2,x,chosen.title,"active")
                details=textwrap.wrap(terminal_text(chosen.detail),width=max(1,panel_width))
                for offset,detail in enumerate(details[:max(0,bottom-start_row-6)]):
                    put(start_row+4+offset,x,detail,"muted")
                after=start_row+6+len(details)
                if after+1<bottom:
                    put(after,x,"Shortcut","muted")
                    put(after+1,x,f"{chosen.key.upper()}  +  Enter","title")
            else:
                put(height - 4, 2, chosen.group + (" / " if chosen.group and chosen.detail else "") + chosen.detail, "muted")
            put(height - 3, 2, hint, "muted")
            put(height - 2, 2, f"↑ ↓ Move · Enter Select · Esc Exit  {selected+1}/{len(entries)}", "title")
            screen.refresh()
            key = screen.get_wch()
            if key in (curses.KEY_UP, "k"):
                selected = (selected - 1) % len(entries)
            elif key in (curses.KEY_DOWN, "j"):
                selected = (selected + 1) % len(entries)
            elif key == curses.KEY_HOME:
                selected = 0
            elif key == curses.KEY_END:
                selected = len(entries) - 1
            elif key == curses.KEY_PPAGE:
                selected = max(0, selected - capacity)
            elif key == curses.KEY_NPAGE:
                selected = min(len(entries) - 1, selected + capacity)
            elif key in ("\n", "\r", curses.KEY_ENTER):
                return entries[selected].key
            elif key == "\x1b" and escape is not None:
                # Escape highlights the exit/discard action; Enter remains an
                # explicit confirmation, avoiding inadvertent loss of edits.
                selected = shortcuts[escape]
            elif isinstance(key, str) and key.lower() in shortcuts:
                selected = shortcuts[key.lower()]
            # Resize and unknown keys redraw only. Nothing mutates here.
