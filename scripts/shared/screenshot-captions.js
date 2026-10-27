import { loadConfig } from '../../config/index.js';
import { RESET_HOURS } from '../../domain/limits.js';

const DEFAULT_TRASH_DAYS = loadConfig({}).trash.retentionDays;


export const SECTIONS = Object.freeze({
  public: { heading: 'Signing in', intro: 'What someone sees before they have a session.' },
  user: { heading: 'Using the app', intro: 'A regular user analyzing photos and keeping their history.' },
  admin: { heading: 'The admin', intro: 'Users, credits, invites, prompts, settings and evaluation.' },
});


export const CAPTIONS = Object.freeze({
  login: {
    section: 'public',
    title: 'Sign in',
    text: 'Email and password. There is no public sign-up: accounts come from invite links.',
  },
  'invite-register': {
    section: 'public',
    title: 'Invite link',
    text: 'A one-time invite opens this form: name, email and password, then the new user is signed in.',
  },
  'reset-password': {
    section: 'public',
    title: 'Reset link',
    text: 'An admin-issued one-time link that sets a new password and signs the user out everywhere.',
  },

  'share-public': {
    section: 'public',
    title: 'Shared result',
    text: 'What anyone with a share link sees: the result card and nothing about the owner. No sign-in needed.',
  },
  'share-unavailable': {
    section: 'public',
    title: 'Link not available',
    text: 'The same page for a revoked link, a result in Trash, a disabled owner, sharing turned off or a made-up address.',
  },

  'not-found': {
    section: 'user',
    title: 'Not found',
    text: 'Unknown pages, and admin pages for anyone who is not an admin.',
  },
  'analyze-empty': {
    section: 'user',
    title: 'Analyze',
    text: 'Choose urine or stool, then drop, pick or photograph an image. Credits show in the header.',
  },
  'analyze-result': {
    section: 'user',
    title: 'Result on the same screen',
    text: 'Color category, swatch, confidence, image quality, intensity, clarity, the reference color chart with the category checked, limits and the disclaimer.',
  },
  'queue-upload': {
    section: 'user',
    title: 'Queue upload',
    text: 'The same picker on the dashboard; the analysis runs in the background.',
  },
  'queue-upload-photo-chosen': {
    section: 'user',
    title: 'Photo chosen',
    text: 'A preview of the chosen photo before it is queued.',
  },
  'job-done': {
    section: 'user',
    title: 'Job page',
    text: 'Refreshes itself while the job runs, then shows the result.',
  },
  dashboard: {
    section: 'user',
    title: 'Dashboard',
    text: 'Credits, the five latest results and any jobs still running.',
  },
  history: {
    section: 'user',
    title: 'History',
    text: 'Every result for this user, filterable by sample type; the trash button moves one to Trash.',
  },
  'history-detail': {
    section: 'user',
    title: 'Result detail',
    text: 'One saved result with its reference color chart, the prompt versions that produced it, and a Move to Trash button.',
  },
  trash: {
    section: 'user',
    title: 'Trash',
    text: `Deleted results wait here for ${DEFAULT_TRASH_DAYS} days: restore one, delete it forever, or empty the whole Trash. The sidebar shows how many are inside.`,
  },
  account: { section: 'user', title: 'Account', text: 'Change your own password.' },

  'admin-invite-created': {
    section: 'admin',
    title: 'Invite created',
    text: 'The one-time invite link is shown once, to copy and send by hand.',
  },
  'admin-reset-link-created': {
    section: 'admin',
    title: 'Reset link created',
    text: `A one-time password reset link for a user, valid for ${RESET_HOURS} hours.`,
  },
  'admin-result-review': {
    section: 'admin',
    title: 'Review a result',
    text: 'Record the correct category and a note; this feeds the evaluation page.',
  },
  'admin-overview': {
    section: 'admin',
    title: 'Overview',
    text: 'Users, queue depth, failed jobs, credits granted and spent, analyses by sample type.',
  },
  'admin-users': {
    section: 'admin',
    title: 'Users',
    text: 'Everyone with an account, their role, status and credit balance.',
  },
  'admin-user-detail': {
    section: 'admin',
    title: 'User detail',
    text: 'Grant or remove credits with a note, see the ledger, issue a reset link, disable, change role.',
  },
  'admin-user-delete-confirm': {
    section: 'admin',
    title: 'Delete a user',
    text: 'Deleting asks for confirmation first and removes all of that user’s data.',
  },
  'admin-user-env-admin': {
    section: 'admin',
    title: 'The .env admin',
    text: 'The owner account is managed in .env, so it cannot be disabled, demoted or deleted here.',
  },
  'admin-invites': {
    section: 'admin',
    title: 'Invites',
    text: 'Create invites for users or admins; list them as pending, used, expired or revoked.',
  },
  'admin-prompts': {
    section: 'admin',
    title: 'Prompts',
    text: 'The shared rules and the urine and stool prompts, with the version each one uses now.',
  },
  'admin-prompt-history': {
    section: 'admin',
    title: 'Prompt history',
    text: 'Every saved version with its message and author; the active one is marked.',
  },
  'admin-prompt-edit': {
    section: 'admin',
    title: 'Edit a prompt',
    text: 'Each save needs a message and becomes a new version, like a commit.',
  },
  'admin-prompt-compare': {
    section: 'admin',
    title: 'Compare versions',
    text: 'A line diff between any two versions, including the code default.',
  },
  'admin-prompt-code-default': {
    section: 'admin',
    title: 'Code default',
    text: 'The prompt as shipped in the code, read-only.',
  },
  'admin-explanations': {
    section: 'admin',
    title: 'Explanations',
    text: 'The educational notes shown with each color category.',
  },
  'admin-explanations-edit': {
    section: 'admin',
    title: 'Edit explanations',
    text: 'One box per sample type and category, versioned like the prompts.',
  },
  'admin-settings': {
    section: 'admin',
    title: 'Settings',
    text: 'Override switches, the model, an encrypted API key, and what is in effect right now.',
  },
  'admin-results': {
    section: 'admin',
    title: 'Results',
    text: 'Every user’s results, filterable by sample type and user.',
  },
  'admin-evaluation': {
    section: 'admin',
    title: 'Evaluation',
    text: 'Accuracy, per-class precision, recall and F1, and a confusion matrix from reviewed results.',
  },
  'history-share-strip': {
    section: 'user',
    title: 'Share link',
    text: 'After Share: the link, a Copy button and Revoke. Anyone with the link can see the result until it is revoked.',
  },
  'admin-shares': {
    section: 'admin',
    title: 'Shared links',
    text: 'Every live link with its owner, clicks, last opened and status, plus View, Details and Revoke.',
  },
  'admin-share-detail': {
    section: 'admin',
    title: 'Share link details',
    text: 'One link with the last 100 views: time, full IP address and a shortened user-agent.',
  },
  'admin-account': {
    section: 'admin',
    title: 'Admin account',
    text: 'The .env admin’s password is managed in .env, so the form is replaced by a note.',
  },
});
