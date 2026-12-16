# Mova Beauty Google OAuth verification video

**YouTube title** Mova Beauty | Google Calendar OAuth Verification Demo

**Visibility** Unlisted. Paste the unlisted video URL into the Google Auth Platform verification request.

## Prepare the recording

- Open the project's [Google Auth Platform Clients page](https://console.cloud.google.com/auth/clients). Write down each assigned OAuth client’s display name, type, and client ID. The Mova production web app uses a Web application client and the callback `https://mova-beauty.co/api/oauth/google/callback`. Confirm the full project roster in Google Cloud.
- Use an approved Google test account, a dedicated calendar named **Mova QA**, and a Mova stylist account with Google Calendar sync available. Use fictional appointment details and a clean browser profile. Pause recording to enter passwords or one-time codes. Hide client secrets and tokens. Client IDs can be shown to identify each flow.
- Use English on Google’s consent screen. If the test account has already granted Mova permission, prepare a fresh approved test account or revoke the existing grant on a dedicated test account before recording the grant again.
- Compare the permissions shown in the live consent screen with the submitted scopes. As implemented when this script was written, Mova requests `calendar.calendarlist.readonly`, `calendar.events`, and `business.manage` in a shared connection flow. If Business Profile stays in the submission, show its real use in the same video. If Mova ships a Calendar-only flow before recording, use its actual consent screen and update the scope list accordingly. [Google’s demo video requirements](https://support.google.com/cloud/answer/15549135?hl=en-GB)

## Recording and narration

| Shot | Show on screen | Narration |
| --- | --- | --- |
| 1. App and clients | Open the Mova Beauty homepage. Switch to Google Auth Platform → Clients. Show the project name and every assigned client’s display name, type, and client ID. | “This is Mova Beauty. Independent stylists use Mova to book appointments and manage their schedule. I’ll show the Google authorization and the features it powers for each OAuth client in this project.” |
| 2. Connect | In Mova, open **Settings → Connections → Google → Connect with Google**. Show the production app URL, the Google account chooser, the entire consent screen in English, and the grant. Return to Mova and show the connected state. | “Google access is optional. The stylist initiates it here and chooses which permissions to grant. After consent, Google returns to Mova Beauty.” |
| 3. Choose a calendar | Open **Settings → Connections → Google Calendar**. Show the list of calendars and select **Mova QA**. Turn on sync if needed. | “Mova uses the read-only calendar-list permission to let the stylist choose the destination calendar. I’m selecting a dedicated calendar for appointments.” |
| 4. Create | In the Mova calendar, create and confirm a fictional appointment for a test service. Show the title and times. In Google Calendar, open **Mova QA** after sync and show the matching event. | “Calendar Events lets Mova create an event on the calendar the stylist selected. Mova sends the service title, start time, and end time. This is one-way sync from Mova to Google Calendar.” |
| 5. Update and cancel | Reschedule the same appointment in Mova. After sync, show that the existing Google event moved to the new time. Cancel the appointment in Mova, then show the Google event is canceled or removed from the normal calendar view. | “When the stylist changes or cancels an appointment, Mova uses Calendar Events to update the same event or mark it canceled so the calendar stays accurate. Read-only calendar access would not support these changes.” |
| 6. Business Profile if requested | Show the authorized Business Profile location and the real permission-dependent features included in the verification request, such as reviewing an imported review or previewing and sending an authorized listing update for a test business. | “This permission is used to manage business locations and the listing or review actions the stylist authorizes.” |
| 7. Disconnect | Return to **Settings → Connections → Google** and show where to disconnect. Use the dedicated test account if demonstrating the full disconnect. | “The stylist can disconnect the integration here. That stops Mova from making future updates to the Google account.” |
| 8. Remaining clients | Add a chapter for each additional OAuth client in the project. Show the client identity, launch its application, repeat its actual consent flow, and demonstrate each requested permission in use. | “This chapter covers [client name and ID]. Here’s where the user authorizes it and how this client uses the granted permissions.” |

Record each action and its real result. Mova runs scheduled calendar sync every five minutes. You can trim waits between actions and results, and label the cut as “After sync.” Keep time changes visible in both apps. Confirm all named clients appear in the finished video, and test playback of the unlisted URL before submitting. [Google’s video submission guidance](https://support.google.com/cloud/answer/13804565?hl=en)

## Calendar Events justification for the verification form

Mova Beauty is a booking and scheduling app for independent beauty professionals. A stylist can connect Google, choose a writable calendar, and enable one-way sync of Mova appointments. Mova uses `https://www.googleapis.com/auth/calendar.events` to create an event with the appointment’s service title and start and end times, update that event when the appointment changes, and mark it canceled when the booking is canceled. Mova stores the provider event ID so it can update the same event later. Read-only scopes cannot create, update, or cancel events. The separate `calendar.calendarlist.readonly` permission serves the calendar picker.

**Suggested YouTube description**

> Mova Beauty Google OAuth verification demonstration. The video shows the Google authorization flow and how a stylist selects a calendar and syncs an appointment from Mova Beauty to Google Calendar. It demonstrates creating, rescheduling, and canceling the same appointment. The chapters identify each OAuth client included in the verification request.
