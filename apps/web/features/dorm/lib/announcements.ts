// Limits of an announcement, the same as the checks of the announcements table and of
// post_announcement (migration announcements, TODO-48). The form uses them for its hints;
// the database is the rule.
export const TITLE_MIN = 3;
export const TITLE_MAX = 100;
export const BODY_MAX = 1000;
