import assert from "node:assert/strict";
import {
  appendTutorialAndLabRows,
  updateTutorialAndLabCapacity,
} from "./src/pages/courseOfferingGroupLogic.js";

const emptyGroup = {
  type: "LECTURE",
  major: "",
  groupNumber: "1",
  lectureGroupNumber: "",
  frequency: "WEEKLY",
  maximumCapacity: "",
  assignedStudentCount: 0,
};

const lectureOne = {
  ...emptyGroup,
  type: "LECTURE",
  major: "CS",
  groupNumber: "1",
  maximumCapacity: "100",
};
const lectureTwo = { ...lectureOne, groupNumber: "2" };

const check = (name, fn) => {
  fn();
  console.log(`PASS ${name}`);
};

check("one tutorial creates its matching lab rows with a locked lecture link", () => {
  const groups = appendTutorialAndLabRows({
    groups: [lectureOne, lectureTwo],
    parentLecture: lectureOne,
    requiredTutorialSlots: 2,
    requiredLabSlots: 2,
    emptyGroup,
  });
  const tutorial = groups.find((group) => group.type === "TUTORIAL");
  const labs = groups.filter((group) => group.type === "LAB");

  assert.equal(tutorial.groupNumber, "1");
  assert.equal(tutorial.lectureGroupNumber, "1");
  assert.equal(labs.length, 2);
  assert.ok(labs.every((lab) => lab.major === "CS" && lab.groupNumber === "1"));
  assert.ok(labs.every((lab) => lab.maximumCapacity === tutorial.maximumCapacity));
});

check("repeated tutorial slots reuse the same tutorial and lab groups", () => {
  const first = appendTutorialAndLabRows({
    groups: [lectureOne],
    parentLecture: lectureOne,
    requiredTutorialSlots: 2,
    requiredLabSlots: 2,
    emptyGroup,
  });
  const second = appendTutorialAndLabRows({
    groups: first,
    parentLecture: lectureOne,
    requiredTutorialSlots: 2,
    requiredLabSlots: 2,
    emptyGroup,
  });

  assert.equal(second.filter((group) => group.type === "TUTORIAL").length, 2);
  assert.equal(second.filter((group) => group.type === "LAB").length, 2);
  assert.ok(
    second
      .filter((group) => group.type === "LAB")
      .every((group) => group.groupNumber === "1")
  );
});

check("tutorial capacity changes propagate to every paired lab row", () => {
  const groups = appendTutorialAndLabRows({
    groups: [lectureOne],
    parentLecture: lectureOne,
    requiredTutorialSlots: 2,
    requiredLabSlots: 2,
    emptyGroup,
  });
  const tutorial = groups.find((group) => group.type === "TUTORIAL");
  const updated = updateTutorialAndLabCapacity(groups, tutorial, "75");

  assert.ok(
    updated
      .filter((group) => group.type === "TUTORIAL" || group.type === "LAB")
      .every((group) => group.maximumCapacity === "75")
  );
});

check("tutorial and lab numbers advance for the next lecture group", () => {
  const groups = appendTutorialAndLabRows({
    groups: [lectureOne, lectureTwo],
    parentLecture: lectureOne,
    requiredTutorialSlots: 1,
    requiredLabSlots: 1,
    emptyGroup,
  });
  const nextGroups = appendTutorialAndLabRows({
    groups,
    parentLecture: lectureTwo,
    requiredTutorialSlots: 1,
    requiredLabSlots: 1,
    emptyGroup,
  });
  const secondTutorial = nextGroups.find(
    (group) => group.type === "TUTORIAL" && group.lectureGroupNumber === "2"
  );
  const secondLab = nextGroups.find(
    (group) => group.type === "LAB" && group.groupNumber === "2"
  );

  assert.equal(secondTutorial.groupNumber, "2");
  assert.equal(secondTutorial.lectureGroupNumber, "2");
  assert.equal(secondLab.major, secondTutorial.major);
});
