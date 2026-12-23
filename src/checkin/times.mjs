// Every half hour, "00:00" to "23:30". The build writes one calendar file for each (vite.config.ts),
// because iPhone opens a real .ics address more reliably than a file made in the page.
export const TIMES = Array.from({ length: 48 }, (_, i) => `${String(i >> 1).padStart(2, "0")}:${i % 2 ? "30" : "00"}`);

// Floating local time: it rings at this hour wherever the device is. Transparent, so it never shows as busy.
export function calendarFile(time, day) {
  const start = `${day}T${time.replace(":", "")}00`;
  return [
    "BEGIN:VCALENDAR", "VERSION:2.0", "PRODID:-//the right tracking app//check-in//EN",
    "BEGIN:VEVENT", `UID:check-in-${time.replace(":", "")}@the-right-tracking-app`, `DTSTAMP:${day}T000000Z`,
    `DTSTART:${start}`, "DURATION:PT5M", "RRULE:FREQ=DAILY", "SUMMARY:check-in", "CLASS:PRIVATE", "TRANSP:TRANSPARENT",
    "BEGIN:VALARM", "ACTION:DISPLAY", "DESCRIPTION:check-in", "TRIGGER:PT0S", "END:VALARM",
    "END:VEVENT", "END:VCALENDAR", "",
  ].join("\r\n");
}
