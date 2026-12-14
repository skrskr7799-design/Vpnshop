// Entry gzip ceilings; one source for build and browser QA. Owner approved admin CSS 28 KiB only.
export function entryBudgets(site) {
  if (site !== "web" && site !== "admin") throw new Error("Unknown frontend: " + site);
  return { js:150*1024, css:(site==="admin"?28:25)*1024 };
}
