# Running a Recruitment Cycle

This guide describes the current v2 applicant and staff workflows. The old
spreadsheet import and review instructions described v1 and no longer match
this application.

## Applicants

1. Open `/recruit` and sign in with a CMU Andrew ID through CMU SSO. Any CMU
   account can authenticate; staff permissions are checked separately.
2. Choose the teams to apply to, complete the shared questions and each team's
   published questions, then review and submit.
3. Return to the applicant dashboard to see submissions. Drafts can be edited
   before submission; published questions are versioned so later edits do not
   change the questions an applicant already answered.

Applications are accepted only when both the recruitment cycle and the team's
opening are open and the team form has a published version.

## Recruitment administrators

1. On a fresh installation, the bootstrap admin signs in, opens **Admin setup**
   at `/admin/setup` and chooses **Enable organization access** once.
2. Create a cycle with future opening and closing times in your browser's
   time zone. Create or select the teams and add an opening for each one.
3. Under **Assign a team director**, choose the team and enter the Andrew ID
   of a person who has already signed in. Confirm the team and cycle. For
   shared questions, open the cycle in **Staff workspace**, choose **Create
   shared form**, then edit and publish it. Additional editor and reviewer
   grants and single-use invitations still require the API.
4. A director or question editor opens their cycle's **Application questions**
   page, creates a draft form for an opening, and edits the questions. A
   director publishes the form when it is ready for applicants.
5. Schedule the cycle, open each team's opening when its time window arrives,
   then open the cycle. Each state change is checked on the server and written
   to the audit log.

The enforced cycle sequence is `draft → scheduled → open → closed → reviewing
→ decisions_released → archived`. Decision release is blocked until the
decision workflow is implemented. Archived cycles reject new form, opening,
invitation, and grant writes.

## Reviewing applications

Committee directors can open the cycle-specific applicant list and detail pages.
They see submitted answers through the same read-only form renderer used by the
applicant portal. Reviewer identities and assignment progress are limited to
authorized directors; private review comments are not included in applicant
detail responses.

The backend reviewer API supports a cycle-scoped queue, autosaved drafts,
explicit submission, and peer-review blinding. Peer reviews appear only after
the current reviewer submits their own. Open `/review` to choose a cycle, select an assignment, and complete the rubric.

## Deployment status

The v2 code is a replacement direction, not a production cutover. Keep the
existing `Labrador Recruiting` deployment serving its current cycle. A separate
Railway and private R2 development environment, end-to-end sign-in check, and
full CI pass are still required before deployment. See [issue #11](https://github.com/scottylabs-labrador/labrador-recruit/issues/11).

Decision management, notification email, analytics, and the final accessibility
pass are also not complete. See the [API guide](api.md) for the current route
surface and authorization model.
