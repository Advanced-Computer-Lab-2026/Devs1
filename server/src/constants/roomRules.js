const LECTURE_ROOM_PATTERN = /^H(?:[1-9]|1\d|20)$/;
const TEACHING_ROOM_PATTERN = /^(?:c[2-7]|[bd][1-4])\.[1-3](?:0[1-9]|10)$/;

const isLectureRoom = (room) => LECTURE_ROOM_PATTERN.test(String(room || "").trim());
const isTeachingRoom = (room) => TEACHING_ROOM_PATTERN.test(String(room || "").trim());

module.exports = {
  LECTURE_ROOM_PATTERN,
  TEACHING_ROOM_PATTERN,
  isLectureRoom,
  isTeachingRoom,
};
