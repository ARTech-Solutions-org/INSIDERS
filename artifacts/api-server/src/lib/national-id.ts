/** Calculate age from an Egyptian national ID using today's date in Cairo. */
export function getAgeFromNationalId(nationalId: string | null | undefined, now = new Date()): number | null {
  if (!nationalId || !/^[23][0-9]{13}$/.test(nationalId)) return null;
  const year = (nationalId[0] === "2" ? 1900 : 2000) + Number(nationalId.slice(1, 3));
  const month = Number(nationalId.slice(3, 5));
  const day = Number(nationalId.slice(5, 7));
  const birthDate = new Date(Date.UTC(year, month - 1, day));
  if (birthDate.getUTCFullYear() !== year || birthDate.getUTCMonth() !== month - 1 || birthDate.getUTCDate() !== day) return null;
  const parts = new Intl.DateTimeFormat("en-US", { timeZone: "Africa/Cairo", year: "numeric", month: "numeric", day: "numeric" }).formatToParts(now);
  const currentYear = Number(parts.find(part => part.type === "year")!.value);
  const currentMonth = Number(parts.find(part => part.type === "month")!.value);
  const currentDay = Number(parts.find(part => part.type === "day")!.value);
  let age = currentYear - year;
  if (currentMonth < month || (currentMonth === month && currentDay < day)) age -= 1;
  return age < 0 ? null : age;
}
