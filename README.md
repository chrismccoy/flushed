# Flushed

A small web app that looks at an image of a urine or stool sample and reports the colour category that is visible in the picture. Users sign in by invitation and spend one credit per analysis; admins manage users, credits, prompts and explanations, and can review results.

Flushed is a private web app that looks at a photo of a urine or stool sample and describes its visible color. Each result comes with a reference color chart, general information about what the color can mean, practical tips, guidance on when to seek medical care, and links to trusted health sources. It is meant for small invited groups run by an administrator, and it never gives a diagnosis.

## Admin Tools

- An overview page shows how many users and admins there are, how busy the analysis queue is, failed jobs, credit totals, and analyses per sample type.
- Admins see a list of every user with their role, status, credit balance and join date.
- Admins can disable or re-enable an account, change a user's role, or delete a user after a separate confirmation page.
- Admins can create a password reset link for a user, which is shown once for the admin to pass on.
- Admins can create single-use invite links for a new user or a new admin, with an optional label, and revoke unused ones.
- A pending invite link can be copied again later only when the server has a storage key set.
- Admins can browse every user's results, filter them by sample type or user, and move any result to that user's Trash.
- Admins can review a result by recording the correct color, marking the analysis right or wrong, and adding a note.
- An evaluation page shows accuracy, per-color scores, a confusion matrix, coverage and the inconclusive rate, based on reviewed results.
- The evaluation page can be narrowed to one sample type or to one version of the analysis instructions.
- Admins can edit the wording of the analysis instructions and the possible explanations, and each save becomes a new version with a short note.
- Admins can view the version history, compare any two versions line by line, view the built-in wording, and restore an earlier version.
- Edited wording only takes effect while its matching switch is turned on in Settings.
- Admins can choose which OpenAI model is used for analysis.
- Admins can store an OpenAI API key that is kept encrypted, with only its last four characters ever shown, or remove it.
- Admins can set how many rows each list page shows, from 5 to 100.
- An "In effect now" panel shows which settings are active and warns about problems such as a key that cannot be read.
- A list of all live share links shows each owner, click count, last visit and whether the link is paused.
- Admins can open a share link's detail page to see its last 100 visits and revoke it.
- Admins can turn public sharing off for everyone and back on again without losing any links.
- The admin account set up on the server cannot be changed, disabled or deleted from the app.
- An admin cannot disable, demote or delete their own account, and at least one active admin always remains.

## Photo Analysis

- Choose urine or stool, add one photo, and the result appears on the same page without reloading.
- Add a photo by dragging it onto the page or choosing a file, and on a phone this can open the camera.
- A preview and the file name show the chosen photo before it is sent.
- Only JPEG, PNG and WebP photos are accepted, and photos over the size limit are turned away with a clear message.
- The Analyze button stays off until a photo is chosen and shows that it is working while the analysis runs.
- Signed-in users can also queue a photo to be analyzed in the background and leave the page.
- A job page shows whether a queued photo is waiting or being analyzed and refreshes itself every few seconds.
- A finished job shows its result and a link to it in History, and a failed job shows what went wrong with a Try again button.
- The dashboard lists jobs still in progress alongside the most recent results.
- If a photo shows no recognizable sample or is too unclear, the result is marked inconclusive instead of guessing.
- If a result was saved but cannot be shown on the page, you are told to find it in History so you do not pay twice.
- Queued photos that are interrupted by a server restart are marked failed and their credit is returned.
- Analysis needs an OpenAI account with an API key, set by the person running the app or stored by an admin.

## Results and Health Information

- Each result shows the predicted color with a matching swatch, a short description of what is visible, and the sample type.
- Each result rates the visual confidence, image quality, apparent color intensity, and clarity or surface appearance.
- A reference color chart shows every color for that sample type with the predicted one highlighted.
- Any problems with the photo, such as poor lighting, are listed so you know how far to trust the result.
- A "Possible explanations" section gives general information about what the color can mean without naming a cause.
- Practical tips suggest general steps you can consider for that color.
- A "When to seek medical care" section gives guidance for concerning or persistent changes, with a label showing how soon to act.
- Colors that can signal something serious, such as red or black stool, are labeled as needing prompt medical attention.
- Links to Mayo Clinic and MedlinePlus pages let you read more from trusted sources.
- Every result carries a fixed reminder that an image cannot determine a cause and is not a diagnosis.
- Each result keeps the wording it was shown with, so later edits by an admin do not change past results.

## Accounts and Sign In

- Sign in with your email and password, and email addresses are not case sensitive.
- New accounts are made only from an invite link from an admin, where you choose your name, email and password.
- A used, expired or revoked invite link explains that you need a new one.
- After signing in you return to the page you were trying to open.
- Change your password from your account page by entering your current one, which signs you out on your other devices.
- An admin can give you a one-time reset link, valid for 24 hours, to set a new password.
- Asking for a new reset link cancels any earlier unused one.
- Passwords must be at least 10 characters long.
- Sign-ins last a set number of days before you need to sign in again.
- A form submitted after your sign-in expired takes you to the sign-in page.
- Nothing is ever emailed, so invite and reset links are passed on by the admin.

## Sharing Results

- Create a public link for one of your results so someone without an account can see it.
- Copy the link with one button, and it keeps working until you revoke it.
- Revoke a link at any time and it stops working at once.
- Each result has at most one live link, and sharing it again gives the same link.
- The shared page shows the full result card but never the photo or anything about the owner.
- A link pauses while its result is in the Trash or its owner's account is disabled, and works again once that changes.
- Every link that cannot be opened shows the same "not available" page without saying why.
- Chat apps that preview links see only a plain page with no result details.
- Visits are counted, leaving out the owner, admins and link preview bots.
- Shared pages are kept out of search engines.

## Security and Privacy

- Photos are processed in memory and are never saved, and only the text findings are kept.
- Photo details such as location data are removed before analysis.
- Photos are sent to OpenAI with a request not to keep them.
- Repeated sign-in, invite, reset and share page attempts are slowed down to stop guessing.
- The number of analyses one person can start in a short time is limited.
- Forms are protected against being submitted from other websites and expire if left open too long.
- Pages that show links or keys are never stored by the browser.
- Error messages never reveal which accounts exist or any internal details.
- Pages tell search engines not to list them.
- A disabled or deleted user is signed out and their waiting jobs are cancelled with a refund.

## History and Trash

- History lists your results newest first and can be filtered by sample type.
- Results you have shared are marked with a Shared label.
- Long lists show an "Older results" link to page back through earlier items.
- Deleting a result asks you to confirm and then moves it to the Trash instead of removing it.
- The Trash shows when each result was deleted and the date it will be removed for good.
- Restore a result from the Trash, delete one forever, or empty the whole Trash.
- Results left in the Trash are removed automatically after the retention period.
- A badge in the menu shows how many results are in your Trash.
- Empty History and Trash pages say so and point you to what to do next.

## Credits

- Each analysis uses one credit, and your balance shows in the top bar.
- The balance turns amber when you cannot afford another analysis, and the Analyze button is turned off.
- A failed analysis gives the credit back automatically.
- Admins can add or remove credits for a user with an optional note, and a removal never goes below zero.
- Each user's credit history shows every change, who made it and why.
- Admins do not use credits and see Unlimited instead of a balance.

## Mobile and Accessibility

- On a phone the side menu becomes a scrolling strip at the top with a sign-out button.
- On a phone the Trash list folds extra columns under each result so nothing scrolls sideways.
- Messages are announced to screen readers, and new results are read out when they appear.
- Confirm prompts move keyboard focus to the Yes button and back again when you choose No.
- Links that open a new tab say so for screen reader users.

## Privacy

Uploaded images are processed in memory. They are re-encoded (rotated, resized to at most 1600px, metadata removed) and sent to OpenAI with `store:false`. No image, thumbnail or base64 is written to disk, to SQLite or to logs, and the image is dropped when the analysis ends. `store:false` asks OpenAI not to keep the request for later retrieval; it is not a zero-retention guarantee, and OpenAI may still retain data under its own policies (for example for abuse monitoring). Only the structured result is stored. Deleted results stay in Trash for `TRASH_RETENTION_DAYS` (30) days unless emptied, then they are deleted permanently; "Delete forever" and "Empty trash" remove them at once. The API key, image data, prompt bodies and raw model output are never logged or shown in error pages.

A shared result is visible to anyone who has its link; the link does not expire until the owner or an admin revokes it. Each visit to a share link records the time, a truncated IP address (IPv4 to /24, IPv6 to /48) and the user-agent. These records are kept for 90 days and are visible to admins only.

## Not a diagnosis

Flushed reports the colour that is visible in an image. It does not diagnose anything. The text shown with every explanation is fixed in code:

> An image cannot determine the cause of a sample's appearance. Lighting, camera settings, containers, and other factors can change what is visible. This is general information, not a diagnosis. If you are concerned about a change, seek advice from a healthcare professional.

The health tips shown with a result are static general information, written from public guidance (Mayo Clinic, MedlinePlus). They are not medical advice and have not been reviewed by a clinician; have them reviewed by a clinician before relying on them in production.
