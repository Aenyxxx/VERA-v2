// Decision 47: the Deployment location line written from the chosen deployment cities (the form keeps it editable).

/** "Baliuag, Bulacan" for one city; "A, B, Bulacan" for up to 3 in one province; else "A, Bulacan and N more". */
export function locationLine(cities) {
  if (cities.length === 0) return "";
  const [first] = cities;
  const oneProvince = cities.every((c) => c.provinceCode === first.provinceCode);
  if (oneProvince && cities.length <= 3) return `${cities.map((c) => c.cityName).join(", ")}, ${first.provinceName}`;
  return `${first.cityName}, ${first.provinceName} and ${cities.length - 1} more`;
}
