// Google sign-in for Drive backup.
// The OAuth Client ID comes from Google Cloud Console (APIs & Services → Credentials →
// OAuth client ID → Web application). It is public by design: it only works on the
// web addresses listed as "Authorized JavaScript origins" for that client.
// Leave it empty to hide Drive backup.
export const GOOGLE_CLIENT_ID = '669968016548-53190evor1nc1n5poiqesmj651reshcd.apps.googleusercontent.com';

// API key, for downloading photos a friend shared (public Drive files, no sign-in).
// Google Cloud Console → Credentials → Create credentials → API key, restricted to
// these websites and to the Google Drive API. Leave empty to share text only.
export const GOOGLE_API_KEY = 'AIzaSyBj1CH7lzW0znFxPqUxcA0C1AcH63CvYEg';
