# Manual test plan

The automated tests (`pnpm test`) cover the server rules and render checks.
This checklist covers what needs real browsers, a live LiveKit room, real
SMS or an iPhone. Use one host account, one second account (to become
co-host), and at least one attendee device.

## 1. Remote audio (iOS)

- [ ] iPhone (Safari and Chrome) joins a webinar as a **viewer without a mic** and hears the host straight after joining.
- [ ] If audio is still blocked, the **"Tap to enable audio"** button shows, and tapping it starts audio.
- [ ] In **Spotlight**, a panelist who isn't on screen can still be heard.
- [ ] No speaker is heard twice (no echo or doubled audio) in any layout.

## 2. Co-host powers

Promote the second account to co-host **while the meeting is running** and don't let them rejoin.

- [ ] The co-host can mute, ask to unmute, and remove a participant (no 403 errors).
- [ ] The co-host can lock chat and set slow mode, and can still send messages while chat is locked.
- [ ] The co-host sees **Record** and can start and stop recording.
- [ ] The co-host sees **End for Everyone**, and ending works for everyone.
- [ ] In a registered webinar, the co-host sees **pending requests** and can approve and reject them.
- [ ] The co-host does **not** see "Make co-host" / "Remove co-host".
- [ ] After the host **demotes** them, the co-host's next moderation action fails.
- [ ] A "Hosts only" chat message reaches the host and the co-host, but not other attendees.

## 3. Webinar layouts

- [ ] A webinar viewer lands in **Presenter**; with no screen share it looks like the old normal view.
- [ ] The webinar layout picker shows only **Presenter** and **Spotlight**.
- [ ] A meet room still shows all 6 layouts, with Grid by default.
- [ ] Embed SDK: in a webinar, `setLayout("grid")` changes nothing, and `setLayout("spotlight")` works.

## 4. Timers

- [ ] Hosts and co-hosts see a pill in the middle of the top bar (from 640 px wide): call time, people in the call, and "N waiting" when people wait to be let in. Clicking it opens Participants. Participants and panelists see no clock.
- [ ] No timer on the screen-share tile; the volume, PiP and fullscreen controls still work.
- [ ] The top bar's left side shows the meeting ID (opens to copy the ID or link), then raised hands and REC; the right side shows the Layout menu.

## 5. Exit pages

- [ ] Host clicks **End for Everyone**: the host and everyone else see **"That's a wrap"**, with no Rejoin.
- [ ] Co-host ends the meeting: same result.
- [ ] A participant is **removed**: they see **"You were removed"**, with no Rejoin.
- [ ] A participant clicks **Leave**: they see **"You left the meeting"**; **Rejoin** brings them back.
- [ ] Turn Wi-Fi off until reconnection gives up: **"You got disconnected"**; **Rejoin** works.
- [ ] Nobody ever lands back on the pre-join screen after leaving.
- [ ] Embed SDK still receives `meeting-ended` and `left`.

## 6. Theme

- [ ] The pre-join page, meeting room, panels, gate pages and exit pages use the dark gray and blue OpenMeet colors.
- [ ] Buttons, toasts, the chat and the participants panel are readable; no blue is left anywhere.
- [ ] Red end and mute controls are still clearly red.

## 7. Phone registration (needs a real MSG91 key and template)

Create three webinars, one each with registration method **Google**, **Phone** and **Either**.

- [ ] The registration method can't be changed after the webinar is created.
- [ ] **Phone** webinar: an Indian number receives a 6-digit OTP by SMS; the code is entered in the same dialog.
- [ ] Resend stays disabled for 30 s after sending.
- [ ] A wrong OTP shows an error; the right OTP completes registration.
- [ ] A number on the pre-approved list joins straight away.
- [ ] A number not on the list shows **pending**. After the host approves it, a manual refresh lets them join.
- [ ] A rejected number can't join, even with a correct OTP.
- [ ] Closing and reopening the tab rejoins without a new OTP until the webinar ends; after it ends, the session is gone.
- [ ] **Google** webinar: a pre-approved email joins straight away; other emails go to pending; the phone option is hidden or refused.
- [ ] **Either** webinar: the same person can register once by Google and once by phone (2 entries), but not twice by the same method.
- [ ] Allowlist: pasting comma- or newline-separated values works; `+91 98765 43210` and `09876543210` are saved as `9876543210`; invalid lines are skipped; thousands of entries import in one paste.
- [ ] The allowlist can be edited until the webinar ends, then it's locked.
- [ ] A co-host can manage the allowlist; an attendee can't.

## Security check: phone session can't be forged

- [ ] Set a cookie `webinar_phone_<webinarId>=<an approved attendee's number>` by hand, then open the webinar. It must ask for an OTP; it must not join as that attendee. The cookie is now signed (`src/server/utils/phone-session.ts`), and the session endpoint clears values it can't verify.
