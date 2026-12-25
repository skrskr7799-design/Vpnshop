"""MZT Control presentation only. Bundled into the source-free launcher.

No Docker, secrets, configuration writes or lifecycle operations live here.
A selected menu key is returned to the existing command dispatcher.
"""
from dataclasses import dataclass
import os
import re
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


# Deliberate foreground colors; never replace the user's background. The
# default terminal foreground can be bright green (real handset SSH case).
_PALETTE = {"title": (183, 35), "label": (246, 90), "text": (252, 37),
            "ok": (114, 32), "warning": (179, 33), "error": (203, 31),
            "unchecked": (109, 36)}


def terminal_style(value, tone="text", *, bold=False):
    color256, basic = _PALETTE[tone]
    extended = "256color" in os.environ.get("TERM", "") or os.environ.get("COLORTERM") in {"truecolor", "24bit"}
    code = f"38;5;{color256}" if extended else str(basic)
    return f"\033[{'1;' if bold else ''}{code}m{value}\033[0m"


def record_tone(label, value):
    # Presentation only; never changes diagnostic result or exit status.
    if label in {"Category", "Recorded result", "Manifest difference"}:
        return {"Failed": "error", "failed": "error", "Attention": "warning", "Not checked": "unchecked",
                "ok": "ok", "reverted": "warning", "changed reference": "warning", "none": "ok"}.get(value, "text")
    if label == "Stage stopped" or label.startswith("Failed (") or value.startswith(("ERROR:", "Requires attention", "Operation incomplete")) or "DIFFERS from rendered limits" in value:
        return "error"
    if label == "Confirmation" or label.startswith("Attention (") or value.startswith(("WARNING:", "No failed checks; review observations")) or value in {"starting", "restarting", "paused", "dead", "unapplied changes"}:
        return "warning"
    if label.startswith("Not checked (") or "NOT CHECKED" in value or value.startswith(("NOT APPLICABLE", "not verified", "No failed checks; some checks not performed")):
        return "unchecked"
    if value in {"OK", "healthy", "running", "ready", "no failed checks", "No failed checks", "matches applied", "accepting connections", "Update complete", "Installation prepared"} or value.startswith("OK:"):
        return "ok"
    return "text"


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

    def width(self):
        try:
            return max(44, min(120, os.get_terminal_size(sys.stdout.fileno()).columns))
        except (AttributeError, OSError, ValueError):
            return 80

    def section(self, title):
        return terminal_style(terminal_text(title).upper(), "title", bold=True)

    def table_row(self, cells, widths, *, tone="text", header=False):
        # Keep every cell visible, including aliases and colliding ID prefixes.
        # Wrap within columns so that no values are silently truncated.
        cells = tuple(terminal_text(cell) for cell in cells)
        style = "label" if header else tone
        wrapped = [textwrap.wrap(cell, width=width, break_long_words=True, break_on_hyphens=False) or [""]
                   for cell, width in zip(cells, widths)]
        rows = []
        for index in range(max(map(len, wrapped))):
            parts = [lines[index] if index < len(lines) else "" for lines in wrapped]
            line = "  ".join(cell + " " * max(0, width-display_width(cell))
                             for cell, width in zip(parts, widths)).rstrip()
            rows.append(terminal_style(line, style, bold=header))
        return "\n".join(rows)

    def resource_header(self):
        return self.table_row(("Service", "CPU (cores)", "RAM (MiB)"), (16, 11, 12), header=True)

    def resource_row(self, label, value):
        match = re.fullmatch(r"CPU (no container limit|[0-9.]+ cores) · RAM (no container limit|[0-9.]+ MiB)( · DIFFERS from rendered limits)?", value)
        if not match:
            # Preserve explicit failures and error messages as normal records.
            return None
        cpu, ram, differs = match.groups()
        cpu = "unlimited" if cpu == "no container limit" else cpu.removesuffix(" cores")
        ram = "unlimited" if ram == "no container limit" else ram.removesuffix(" MiB")
        row = self.table_row((label.removeprefix("Resources "), cpu, ram), (16, 11, 12),
                             tone="error" if differs else "text")
        if differs:
            row += "\n  " + terminal_style("DIFFERS from rendered limits", "error")
        return row

    def notification(self, message, tone):
        if not self.rich():
            return message
        return "\n".join(terminal_style(line, tone, bold=tone in {"title", "warning", "error"})
                         for line in textwrap.wrap(terminal_text(message), width=self.width(),
                                                   break_long_words=True, break_on_hyphens=False) or [""])

    def stage_scale(self, done, total, *, active=False):
        # Fixed stage count, not a time/byte percentage. No cursor movement:
        # the SSH transcript is readable even during asynchronous heartbeats.
        marks = [terminal_style("●", "ok") for _ in range(done)]
        if done < total and active:
            marks.append(terminal_style("◉", "title", bold=True))
        marks.extend(terminal_style("○", "label") for _ in range(total - len(marks)))
        return " ".join(marks) + "   " + terminal_style(f"{done}/{total} stages complete", "label")

    def phase_row(self, marker, value, tone, *, indent=0):
        prefix = " " * indent
        lines = textwrap.wrap(value, width=self.width()-indent-2,
                              break_long_words=True, break_on_hyphens=False) or [""]
        return prefix + terminal_style(marker, tone, bold=True) + " " + ("\n" + prefix + "  ").join(
            terminal_style(line, "error" if tone == "error" else "text") for line in lines)

    def progress_record(self, label, value):
        stage = re.fullmatch(r"Stage ([0-9]+)/([0-9]+)", label)
        if stage:
            current, total = map(int, stage.groups())
            if 1 <= current <= total <= 8:
                return "\n" + self.stage_scale(current-1, total, active=True) + "\n" + self.phase_row("◉", label + " · " + value, "title")
        if label in {"Update progress", "Install progress", "Completed stages"}:
            counts = re.fullmatch(r"([0-9]+)/([0-9]+)(?: stages complete)?", value)
            if counts:
                done, total = map(int, counts.groups())
                if 0 <= done <= total <= 8:
                    return self.stage_scale(done, total)
        if label == "Stage complete":
            return self.phase_row("✓", value, "ok")
        if label == "Stage stopped":
            return self.phase_row("×", value, "error")
        if label in {"Install", "Update", "Up", "Backup"}:
            # These labels are the existing progress() emission points, not
            # arbitrary subprocess output. Preserve the complete phase text.
            if re.search(r" · OK(?: · [0-9]+s)?$", value):
                marker, tone = "✓", "ok"
            elif re.search(r" · FAILED(?: · [0-9]+s)?$", value):
                marker, tone = "×", "error"
            elif " · still running (" in value or " · SKIPPED (" in value:
                marker, tone = "·", "unchecked"
            elif re.fullmatch(r"Image [0-9]+/[0-9]+ already present · .+", value):
                marker, tone = "✓", "ok"
            else:
                marker, tone = "·", "label"
            return self.phase_row(marker, value, tone, indent=2)
        if label == "Image progress":
            # This counter is unique required images confirmed available,
            # never transfer bytes, layer percentages, or an ETA.
            count = re.match(r"([0-9]+)/([0-9]+) available", value)
            complete = count and count[1] == count[2]
            return self.phase_row("✓" if complete else "◉", value, "ok" if complete else "title", indent=2)
        return None

    def record(self, label, value):
        # Keep pipelines, redirected output, NO_COLOR and unsupported terminals
        # byte-compatible with the original line-oriented reports.
        if not self.rich():
            return f"{label:<24} {value}"
        width = self.width()
        label, value = terminal_text(label), terminal_text(value)
        stage = self.progress_record(label, value)
        if stage is not None:
            return stage
        if label.startswith("Resources "):
            resource = self.resource_row(label, value)
            if resource is not None:
                return resource
        tone = record_tone(label, value)
        def paint(line):
            return terminal_style(line, tone, bold=tone in {"warning", "error"})
        # Keep more room for values on phone-sized terminals; very long
        # labels stack instead of being clipped or stealing the value column.
        column = min(25, max(15, width // 4))
        if width >= 54 and display_width(label) < column:
            prefix = label + " " * (column-display_width(label))
            lines = textwrap.wrap(value, width=width-column, break_long_words=True, break_on_hyphens=False) or [""]
            return terminal_style(prefix, "label") + ("\n" + " "*column).join(paint(line) for line in lines)
        lines = textwrap.wrap(value, width=width-2, break_long_words=True, break_on_hyphens=False) or [""]
        return terminal_style(label, "label") + "\n" + "\n".join("  " + paint(line) for line in lines)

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
                neutral = 252 if curses.COLORS >= 256 else curses.COLOR_WHITE
                muted = 246 if curses.COLORS >= 256 else curses.COLOR_WHITE
                curses.init_pair(2, neutral, -1)
                curses.init_pair(3, muted, -1)
                colors["normal"] = curses.color_pair(2)
                colors["muted"] = curses.color_pair(3) | (curses.A_DIM if curses.COLORS < 256 else 0)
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
                    put(row, 9, entry.detail, "muted")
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
                    put(after+1,x,(f"{chosen.key.upper()}  +  Enter" if len(chosen.key) == 1 else "↑ ↓  +  Enter"),"title")
            else:
                put(height - 4, 2, chosen.group + (" / " if chosen.group and chosen.detail else "") + chosen.detail, "muted")
            put(height - 3, 2, hint, "muted")
            footer = (f"↑ ↓ Move · Enter Select · Esc Exit  {selected+1}/{len(entries)}" if width >= 55
                      else f"↑↓ Move · Enter · Esc  {selected+1}/{len(entries)}")
            put(height - 2, 2, footer, "title")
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
