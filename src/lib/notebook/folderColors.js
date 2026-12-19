// Folder colours (pure, browser and server). A folder may have its own colour
// (`color`, picked by the user); an area's folder also carries the area's
// Planner colour (`areaColor`, kept in step by areaFolders.js) and uses it
// until one is picked. Area folders draw filled, other folders outlined, so
// the two always look different. The class names are written out in full for
// Tailwind.

export const FOLDER_COLORS = [
  { key: "blue", label: "Blue", text: "text-blue-500 dark:text-blue-400", swatch: "bg-blue-500" },
  { key: "green", label: "Green", text: "text-green-500 dark:text-green-400", swatch: "bg-green-500" },
  { key: "teal", label: "Teal", text: "text-teal-500 dark:text-teal-400", swatch: "bg-teal-500" },
  { key: "purple", label: "Purple", text: "text-purple-500 dark:text-purple-400", swatch: "bg-purple-500" },
  { key: "pink", label: "Pink", text: "text-pink-500 dark:text-pink-400", swatch: "bg-pink-500" },
  { key: "red", label: "Red", text: "text-red-500 dark:text-red-400", swatch: "bg-red-500" },
  { key: "orange", label: "Orange", text: "text-orange-500 dark:text-orange-400", swatch: "bg-orange-500" },
  { key: "yellow", label: "Yellow", text: "text-yellow-500 dark:text-yellow-400", swatch: "bg-yellow-500" },
  { key: "gray", label: "Gray", text: "text-gray-500 dark:text-gray-400", swatch: "bg-gray-500" },
];
export const FOLDER_COLOR_KEYS = FOLDER_COLORS.map((c) => c.key);

const byKey = new Map(FOLDER_COLORS.map((c) => [c.key, c]));

/** The colour a folder shows: its own, else its area's, else none. */
export function folderColorKey(folder) {
  return (folder?.color && byKey.has(folder.color) && folder.color) || (folder?.areaColor && byKey.has(folder.areaColor) && folder.areaColor) || null;
}

/** Tailwind text class for the folder icon. */
export function folderIconClass(folder) {
  const key = folderColorKey(folder);
  if (key) return byKey.get(key).text;
  return folder?.area ? "text-primary" : "text-accent";
}
