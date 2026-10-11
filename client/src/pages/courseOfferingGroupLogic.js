const logicalGroupKey = (group) => `${group.major || ""}:${Number(group.groupNumber)}`;

const groupRowsByType = (groups, type) => {
  const rowsByGroup = new Map();
  groups
    .filter((group) => group.type === type)
    .forEach((group) => {
      const key = logicalGroupKey(group);
      if (!rowsByGroup.has(key)) rowsByGroup.set(key, []);
      rowsByGroup.get(key).push(group);
    });
  return rowsByGroup;
};

const firstAvailableTutorialNumber = (groups, major) => {
  const used = new Set(
    groups
      .filter((group) => group.type === "TUTORIAL" && group.major === major)
      .map((group) => Number(group.groupNumber))
  );
  let number = 1;
  while (used.has(number)) number += 1;
  return number;
};

export const appendTutorialAndLabRows = ({
  groups,
  parentLecture,
  requiredTutorialSlots,
  requiredLabSlots,
  emptyGroup,
}) => {
  const major = parentLecture?.major;
  const lectureNumber = Number(parentLecture?.groupNumber);
  if (!major || !Number.isInteger(lectureNumber)) return groups;

  const tutorialGroups = groupRowsByType(groups, "TUTORIAL");
  const incomplete = [...tutorialGroups.values()].find(
    (rows) =>
      rows[0].major === major &&
      Number(rows[0].lectureGroupNumber) === lectureNumber &&
      rows.length < requiredTutorialSlots
  );
  const groupNumber = incomplete
    ? String(incomplete[0].groupNumber)
    : String(firstAvailableTutorialNumber(groups, major));
  const tutorialKey = `${major}:${Number(groupNumber)}`;
  const existingTutorialRows = tutorialGroups.get(tutorialKey) || [];
  const tutorial = {
    ...emptyGroup,
    type: "TUTORIAL",
    major,
    groupNumber,
    lectureGroupNumber: String(lectureNumber),
    frequency: "WEEKLY",
    maximumCapacity: existingTutorialRows[0]?.maximumCapacity ?? "",
    assignedStudentCount: existingTutorialRows[0]?.assignedStudentCount ?? 0,
  };
  let nextGroups = [...groups, tutorial];

  if (requiredLabSlots > 0) {
    const labGroups = groupRowsByType(nextGroups, "LAB");
    const existingLabRows = labGroups.get(tutorialKey) || [];
    nextGroups = nextGroups.map((group) =>
      group.type === "LAB" && logicalGroupKey(group) === tutorialKey
        ? { ...group, maximumCapacity: tutorial.maximumCapacity }
        : group
    );

    for (let index = existingLabRows.length; index < requiredLabSlots; index += 1) {
      nextGroups.push({
        ...emptyGroup,
        type: "LAB",
        major,
        groupNumber,
        frequency: "WEEKLY",
        maximumCapacity: tutorial.maximumCapacity,
        assignedStudentCount: 0,
      });
    }
  }

  return nextGroups;
};

export const updateTutorialAndLabCapacity = (groups, tutorial, capacity) => {
  const tutorialKey = logicalGroupKey(tutorial);
  return groups.map((group) =>
    (group.type === "TUTORIAL" || group.type === "LAB") &&
    logicalGroupKey(group) === tutorialKey
      ? { ...group, maximumCapacity: capacity }
      : group
  );
};
