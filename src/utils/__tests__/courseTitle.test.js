import { formatCourseTitle } from '../courseTitle';

describe('formatCourseTitle', () => {
  test('collapses identical club and course names', () => {
    expect(formatCourseTitle('Ocean Dunes Golf Club', 'Ocean Dunes Golf Club', 'White'))
      .toBe('Ocean Dunes Golf Club · White');
  });

  test('keeps both names when they differ', () => {
    expect(formatCourseTitle('Pebble Creek', 'North Course', 'White'))
      .toBe('Pebble Creek — North Course · White');
  });

  test('collapses identical names ignoring case and whitespace', () => {
    expect(formatCourseTitle('  Ocean   Dunes Golf Club ', 'ocean dunes golf club', ' Blue '))
      .toBe('Ocean Dunes Golf Club · Blue');
  });

  test('omits the course segment when the course name is missing', () => {
    expect(formatCourseTitle('Pebble Creek', '', 'White')).toBe('Pebble Creek · White');
    expect(formatCourseTitle('Pebble Creek', undefined, 'White')).toBe('Pebble Creek · White');
    expect(formatCourseTitle('Pebble Creek', null, 'White')).toBe('Pebble Creek · White');
  });

  test('omits the tee segment when the tee name is missing, with no stray separator', () => {
    expect(formatCourseTitle('Pebble Creek', 'North Course', '')).toBe('Pebble Creek — North Course');
    expect(formatCourseTitle('Pebble Creek', 'North Course')).toBe('Pebble Creek — North Course');
  });

  test('omits both segments cleanly when course and tee are missing', () => {
    expect(formatCourseTitle('Pebble Creek', '', '')).toBe('Pebble Creek');
  });

  test('returns an empty string when everything is missing, never a stray separator', () => {
    expect(formatCourseTitle('', '', '')).toBe('');
    expect(formatCourseTitle(undefined, undefined, undefined)).toBe('');
  });

  test('falls back to the course name alone when the club name is missing', () => {
    expect(formatCourseTitle('', 'North Course', 'White')).toBe('North Course · White');
  });
});
