function getScheduleName(schedule) {
  const name = String(schedule?.name || schedule?.config?.subject || "").trim();
  return name || "Untitled task";
}

function splitCopyName(value) {
  const match = /^(\d+)-(.+)$/.exec(value);
  if (!match) return { baseName: value, copyNumber: 0 };

  const copyNumber = Number(match[1]);
  return {
    baseName: match[2].trim(),
    copyNumber: Number.isSafeInteger(copyNumber) ? copyNumber : 0,
  };
}

export function nextScheduleCopyName(schedule, existingSchedules = []) {
  const { baseName } = splitCopyName(getScheduleName(schedule));
  const normalizedBaseName = baseName.toLowerCase();
  let nextCopyNumber = 1;

  for (const existingSchedule of existingSchedules) {
    const existing = splitCopyName(getScheduleName(existingSchedule));
    if (existing.baseName.toLowerCase() !== normalizedBaseName) continue;
    nextCopyNumber = Math.max(nextCopyNumber, existing.copyNumber + 1);
  }

  return `${nextCopyNumber}-${baseName}`;
}
