function clean(value) {
  return (value ?? '').replace(/\s+/g, ' ').trim();
}

// Builds a course title from a club name, course name and tee name,
// collapsing the course name into the club name when they're the same
// (ignoring case/whitespace) — the GolfCourseAPI returns both for every
// course, and for single-course clubs they're identical, which otherwise
// shows up as "Ocean Dunes Golf Club — Ocean Dunes Golf Club · White".
export function formatCourseTitle(clubName, courseName, teeName) {
  const club = clean(clubName);
  const course = clean(courseName);
  const tee = clean(teeName);

  const sameName = club && course && club.toLowerCase() === course.toLowerCase();
  const base = (sameName ? [club] : [club, course].filter(Boolean)).join(' — ');

  return [base, tee].filter(Boolean).join(' · ');
}
