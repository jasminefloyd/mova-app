# Mova Help starter articles

Source for the starter Support Articles (migration 0145). Written from the Mova User Guide for Stylists (Dec 2026).
They load as **drafts**: check each one against the app in Admin › Support articles, then publish it.
After that, the admin editor is the source of truth; this file is not read again.

Format: each article starts with `--- slug`, then `key: value` lines, a blank line, then the body.
Body: blank-line separated blocks. `## ` heading, `### ` subheading, `1. ` numbered steps, `- ` bullets,
`> tip: ` or `> note: ` callouts, anything else a paragraph. `**bold**` works inside text.

--- getting-started-setup
title: Set up Mova in six steps
topic: getting_started
screens: home, settings
keywords: setup, sign up, onboarding, finish setup, go live, publish page
path: settings
order: 10
summary: The six setup steps, what each one asks for, and when your page goes live.

Setup takes six short steps, and your booking page goes live at the end.

1. **Account.** Enter your email and your first and last name, then type the six-digit code Mova emails you. Only you see your name.
2. **Profile.** Choose your display name and your link (3–30 lowercase letters, numbers or hyphens). Add up to five specialties and a short About you.
3. **Photo.** Take or choose a clear photo (JPEG, PNG, WebP or HEIC, up to 10 MB). You can tap Later and add it in Settings.
4. **Location.** Add the place clients book you. You can add more later.
5. **Services.** Add at least one service with its length, price and any deposit.
6. **How you get paid.** Choose the payment methods you accept.

When you tap **Finish setup**, Mova publishes your page and turns on booking.

> tip: Your profile stays yours when you change salons, so you only set it up once.

--- sign-in-code
title: Signing in with a code
topic: getting_started
screens: home
keywords: password, login, sign in, code, email code, didn't get code
order: 20
summary: Mova has no password. Here's how the emailed code works and what to do if it doesn't arrive.

There's no password in Mova. Each time you sign in, Mova emails you a six-digit code.

1. Enter the email you signed up with.
2. Open the email from Mova and type the code.

Can't find the code? Check your spam or promotions folder, or tap **Send a new code**.

> note: If you run more than one business on Mova, you choose which one after signing in.

--- install-the-app
title: Put Mova on your home screen
topic: getting_started
screens: home, notifications
keywords: install, app, home screen, add to home screen, iphone, android, download
order: 30
summary: Install Mova from your browser so it opens like an app and can send notifications.

Mova is an app you install from the browser.

- **iPhone:** open Mova in Safari, tap **Share**, then **Add to Home Screen**.
- **Android and desktop:** tap **Install** on the Get the Mova app banner on Home, or choose Install app from the browser menu.

> tip: On iPhone, install Mova to your home screen first, then turn on notifications. Push notifications need it.

--- turn-on-notifications
title: Turn on notifications
topic: getting_started
screens: notifications, settings, home
keywords: notifications, push, alerts, email alerts, not getting notified
path: settings/notifications
order: 40
summary: Choose how Mova tells you about requests, cancellations, messages, reminders and reviews.

Go to **Settings › Language & notifications**.

1. For each alert, choose email, push or both: new booking requests, cancellations, client messages, a reminder 1 hour before each appointment, and new reviews.
2. Push is set up once on each phone or computer. On iPhone, install Mova to your home screen first.

If push is blocked, allow notifications for Mova in your browser settings, then come back and turn it on.

> note: Anything you miss also collects in your Mova notifications list.

--- booking-requests
title: Accept, suggest a time or decline a request
topic: booking_calendar
screens: calendar, home, appointment
keywords: request, accept, decline, suggest time, pending, needs you, expire, approve booking
path: calendar
order: 10
summary: How booking requests work at a Request location, and what each choice tells the client.

At a location set to **Request**, new bookings wait for you. You'll find them on Home under **Needs you**, in **Calendar › Requests**, and in a notification.

Each request shows the client, service, length, any deposit, and how long you have to answer.

- **Accept** confirms it, and the client gets a confirmation.
- **Suggest a time** offers another open slot. The client can accept or decline it.
- **Decline** tells the client you can't take that time.

> tip: Check the salon's own book before you accept. Mova can't see it.

A request you don't answer in time expires on its own. You set how long you have under each location's **Request expiry**.

--- instant-vs-request
title: Instant booking or requests: which to use
topic: booking_calendar
screens: locations, calendar
keywords: instant booking, request to book, booking mode, confirm automatically, salon confirms
path: settings/locations
order: 20
summary: Each location has its own booking mode. Here's how to choose and change it.

Every location has a **booking mode**:

- **Instant:** bookings confirm right away. Best where you control your own calendar, like your suite.
- **Request:** you approve each booking. Best where the salon keeps its own book.

To change it:

1. Go to **Settings › Locations & hours**.
2. Tap the location, then **Edit hours & rules**.
3. Choose **Instant** or **Request**, and save.

At a Request location, clients see "Not confirmed yet" until you accept.

--- locations-and-hours
title: Add a location and set its hours and rules
topic: booking_calendar
screens: locations
keywords: location, add location, hours, salon, suite, booth, notice, booking horizon, cancellation notice, buffer
path: settings/locations
order: 30
summary: Add each place you work, with its own hours, booking mode, payment rules and notice times.

Go to **Settings › Locations & hours** and tap **+** to add a place. Each location has its own settings:

- **Location type:** suite rental, booth or chair, commission salon, or mobile/home.
- **Booking mode:** Instant or Request.
- **Who collects payment:** you, or the salon (tracked only, no Mova fee).
- **Weekly hours** and **date exceptions** (custom hours or closed on a date).
- **Minimum notice:** how soon before a slot clients can still book it.
- **Booking horizon:** how many days ahead clients can book.
- **Buffer:** time kept free after each appointment.
- **Cancellation notice** and **request expiry**.
- **Address, parking and entry**, shown to clients so they can find you.

> tip: Each location gets its own color on your calendar.

--- turn-off-a-location
title: Stop booking at one location
topic: booking_calendar
screens: locations
keywords: turn off booking, pause location, stop booking, close location, leaving salon
path: settings/locations
order: 40
summary: Turn off booking at a place without touching your other locations.

1. Go to **Settings › Locations & hours**.
2. Open the location and tap **Turn off booking**.

Mova first checks for open bookings there. Complete, cancel or resolve each one in your calendar before you switch it off. Mova never cancels bookings for you.

**Turn booking on** brings it back with all its settings.

--- salon-bookings-not-showing
title: Why salon bookings don't show in Mova
topic: booking_calendar
screens: calendar, locations, connections
keywords: salon system, missing appointments, double booking, external calendar, not showing, google calendar events
path: calendar/block-time
order: 50
summary: Mova only shows bookings made through Mova. Block other time so clients can't double-book you.

Your Mova calendar shows bookings made through your Mova page and the ones you add yourself. Bookings made in a salon's own system, or events in your personal Google or Apple calendar, don't appear in Mova.

To avoid double-booking, **block that time** in Mova:

1. In **Calendar**, tap **+** › **Block time**.
2. Add a private label, choose all day or a time range, one location or all, and repeat it weekly if you like.

Clients can't book blocked time.

> note: Calendar sync is one way. Mova appointments appear on your Google or Apple calendar, but events there don't block times in Mova.

--- add-an-appointment
title: Book a client in yourself
topic: booking_calendar
screens: calendar, clients, client
keywords: new appointment, add appointment, book client, manual booking, walk in
path: calendar/new-appointment
order: 60
summary: Add an appointment for a client, at any location, from the calendar.

1. In **Calendar**, tap **+** › **New appointment**.
2. Pick a client, or add a new one.
3. Choose the location, one or more services, the date and start time.
4. Mova checks the time and tells you if it's free or overlaps something. Tap **Book appointment**.

You can also start from a client's profile with **Book again**.

--- block-time
title: Block a break, day off or holiday
topic: booking_calendar
screens: calendar
keywords: block time, lunch, day off, vacation, holiday, time off, unavailable
path: calendar/block-time
order: 70
summary: Keep clients from booking times you aren't working.

1. In **Calendar**, tap **+** › **Block time**.
2. Choose a type (personal break, holiday, time off or other) and add a private label.
3. Choose all day or a time range, and one location or all.
4. Repeat it weekly if you like, and save.

If an appointment already falls inside that time, Mova asks before blocking.

--- running-late-and-changes
title: Running late, rescheduling and no-shows
topic: booking_calendar
screens: appointment, calendar
keywords: running late, late, reschedule, move appointment, no show, cancel appointment, mark complete
path: calendar
order: 80
summary: What you can do from an appointment, and what each action tells the client.

Open the appointment to:

- **Mark complete** when the visit is done. This is what sends the review request.
- **Reschedule** to an open time. It updates as soon as you save.
- **Running late** (under More): pick how late you'll be. Mova lets your next client know and either keeps their time or offers a new one. The salon isn't notified.
- **Mark no show**, after you confirm. It changes the appointment's status and your weekly totals.
- **Cancel appointment.** Any deposit refund is a separate step.

--- connect-stripe
title: Connect Stripe to take cards and deposits
topic: payments
screens: payments, connections, get_paid
keywords: stripe, connect, card payments, in review, payouts, bank account, accept cards
path: settings/connections/stripe
order: 10
summary: Set up Stripe once to take deposits, pay links, pay QR and cards.

1. Go to **Settings › Connections › Stripe** (or **Settings › Payments & payouts**).
2. Tap **Connect with Stripe**. Stripe asks for your ID and a bank account. Mova never sees your bank login.
3. While Stripe reviews your details, the status shows **In review**. Clients can still book, and you can record cash.

Once it says **Active**, you can ask for deposits, send pay links, show a pay QR, and take card, Apple Pay or Google Pay.

--- how-deposits-work
title: How deposits work
topic: payments
screens: services, payments, appointment
keywords: deposit, no deposit, require deposit, percentage, deposit not showing, no-show protection
path: settings/services
order: 20
summary: Set a deposit per service, and where clients pay it.

Set a deposit on each service in **Settings › Services, prices & deposits**:

1. Open the service and turn on **Require a deposit**.
2. Choose a fixed amount or a percentage (0–100), and save.

Clients pay the deposit when they book at a location where you collect payment. The appointment then shows the deposit and the balance due.

> note: At a location where the salon collects payment, clients book without a deposit. Deposits also need Stripe to be Active and **Ask for deposits** turned on in Settings › Connections › Stripe.

--- get-paid-at-the-chair
title: Take payment at the chair
topic: payments
screens: get_paid, appointment
keywords: get paid, record pay, pay link, pay qr, cash, venmo, checkout, take payment, balance
path: calendar
order: 30
summary: Card by pay link or QR, or record cash and other payments.

Open the appointment and tap **Record pay** to open Get paid. Then choose how the client is paying:

- **Text a pay link:** tap Send pay link, then Text the client. Your Messages app opens with the link ready.
- **Show a pay QR code:** the client scans it and pays on their own phone.
- **Cash:** enter the amount and save. It's a record only, with no fee.
- **Other** (Venmo, a gift card): type how you were paid and save. Also a record only.

For cash and other, say who received it: you or the salon.

> note: A pay link is always for the full balance and works for 23 hours. Card needs Stripe and doesn't appear at a location where the salon collects.

--- refunds
title: Refund a card payment
topic: payments
screens: appointment, money
keywords: refund, give money back, partial refund, cancel deposit
path: calendar
order: 40
summary: Refund all or part of a card payment taken through Mova.

Only card payments processed through Mova can be refunded.

1. Open the completed appointment and tap **Refund**.
2. Choose a full or partial amount and review it.
3. Tap **Submit refund**. It goes back to the client's original card or wallet.

> note: A refund can't be undone, and it doesn't change the appointment's status. Check the cancellation and deposit policy the client agreed to first.

--- payouts-and-fees
title: Payouts, fees and the Money page
topic: payments
screens: money, payments, reports
keywords: payout, when do i get paid, fees, mova fee, stripe fee, money, earnings, bank
path: money
order: 50
summary: Where to see payouts and what Mova and Stripe charge on card payments.

**Payouts.** Settings › Connections › Stripe shows the bank your payouts go to, your payout schedule and your next payout. Stripe sets payout timing.

**Mova's fee** applies only to card payments Mova processes:

- Free plan: 1.5%
- Pro: 1.0%
- AI + Growth: 0.75%

Stripe's processing fee is extra. There's no Mova fee on cash, other or salon-collected payments.

**Reports › Money** shows a month at a time: service value, fees, refunds, and an estimate of what comes to you.

> note: The Money estimate isn't a payout statement. It leaves out what salons pay you and taxes.

--- client-notes
title: Client profiles and private notes
topic: clients
screens: client, clients
keywords: notes, formula, color formula, before after, sensitive, pinned note, before you start
path: clients
order: 10
summary: Keep notes, formulas and photos that show before every appointment.

A client's profile has two parts:

- **Profile & notes:** contact details, contact preferences and general notes. Give each note a category. Mark a note **Sensitive** to encrypt it, or pin it to **Show before every appointment**.
- **Visits:** every appointment, newest first. Open a visit to add before and after photos, what was done, products and settings, and a **For next time** note.

Pinned notes and last visit's For next time show on the appointment in a **Before you start** card.

> note: Notes are only ever yours. Clients and other stylists never see them.

--- add-and-import-clients
title: Add or import clients
topic: clients
screens: clients
keywords: add client, import, csv, upload clients, duplicates, merge, consent
path: clients/import
order: 20
summary: Add clients one at a time, or bring your list in from a CSV file.

**Add one:** tap **Add client**, then enter their name, mobile, email and message language. Tick only what the client actually agreed to. Each box starts unticked.

**Import a list:**

1. In **Clients**, tap **Import** and choose a CSV file.
2. Mova previews the import and flags possible duplicates. For each, choose **Merge** or **Keep both**.
3. Tap **Import clients**.

> note: Imported clients are not opted in to marketing.

--- export-or-delete-client
title: Export or delete a client
topic: clients
screens: client, privacy
keywords: export client, delete client, remove client, client data request
path: clients
order: 30
summary: Download one client's record, or remove them for good.

On a client's profile:

- **Export client data** downloads their record.
- **Delete client** permanently removes them, their notes and their private visit photos.

To download everything at once, use **Export business data** in Settings › Privacy & data.

--- review-requests
title: Get reviews and add your Google review link
topic: reviews
screens: reviews, appointment
keywords: review request, ask for review, google review link, verified review, pending review
path: reports/reputation
order: 10
summary: How Mova asks for reviews after a visit, and where your Google link goes.

Mova asks for a review only after a completed visit, so every Mova review is from a real client.

1. You tap **Mark complete** on the appointment.
2. If **Ask for a review after a visit** is on and the client agreed to review requests, they get an email.
3. They rate the visit and can also leave it on Google, if you've added your Google review link.

Both settings are at the bottom of the **Reviews** tab, under **Review requests**.

--- reply-to-reviews
title: Reply to a review
topic: reviews
screens: reviews
keywords: reply, respond, google review reply, suggest a reply, edit reply
path: reports/reputation
order: 20
summary: Reply to Mova and Google reviews, with a suggested reply if you want one.

Every review has one **Reply** button.

- **Mova review:** write and **Save reply**. It shows under the review and on your page. Your first reply is also emailed to the client.
- **Google review:** write and **Post reply to Google**. It posts publicly under your business name. This needs Google connected with Google reviews on.

Tap **Suggest a reply** in the reply box and Mova writes one from the review. Edit it however you like before you save.

--- concierge-setup
title: Set up the AI Concierge
topic: ai_growth
screens: concierge, revenue
keywords: concierge, ai assistant, chat on your page, teach it, faq, answers clients, pause concierge
path: growth/concierge
order: 10
summary: Turn on the Concierge chat on your booking page and teach it your answers.

The AI Concierge answers clients in the chat on your booking page while you work, and hands you anything that needs your judgment.

1. Open the spark button on Home, then **Concierge**.
2. Under **Teach it › Where it answers**, turn on **Chat on your page**.
3. Under **Teach it**, add answers: FAQs, how to prep, policies and location details.

What always comes to you: quotes, exceptions and complaints.

> note: For now the Concierge answers only in the chat on your booking page. Texts, missed calls and Instagram messages aren't available yet. The Concierge comes with AI + Growth.

--- pricepilot
title: Check your prices with PricePilot
topic: ai_growth
screens: price_pilot, revenue, services
keywords: pricepilot, price, raise prices, compare prices, market, competitor menu
path: growth/price-pilot
order: 20
summary: Compare your prices with nearby salons' menus. PricePilot only ever suggests.

1. Open the spark button on Home, then **PricePilot** › **Turn on PricePilot**.
2. Mova reads nearby salons' public menus. This can take a few minutes.
3. Each service shows **Raise**, **Hold** or **Needs data**. Tap one to see why.
4. To change a price, tap **Update to $…** and confirm. New bookings use it right away.

> note: Mova never changes your prices without your OK. PricePilot comes with AI + Growth, with 50 checks a month.

--- seat-filler
title: Fill a cancelled slot with Seat Filler
topic: ai_growth
screens: revenue
keywords: seat filler, cancellation, open slot, fill slot, last minute
path: growth
order: 30
summary: When a time opens up, Mova finds clients who fit it and drafts the offer.

When a cancellation or no-show opens a time, Seat Filler finds clients who are due to rebook and agreed to texts, and drafts a personal text.

1. Review the slot, how many clients match, and the message.
2. Tap **Approve text & send wave 1**. Mova texts a small group, then the next group if no one books.
3. The first client to book gets it.

> note: Messages to clients stay off until Mova's texting service is switched on. You can set everything up now. Seat Filler comes with AI + Growth.

--- share-your-link-and-qr
title: Share your booking link and QR code
topic: account
screens: qr, profile, settings
keywords: qr code, booking link, share link, instagram bio, print qr, my page
path: settings/qr
order: 10
summary: One link and one QR code work for every place you work.

Go to **Settings › Show my QR code**. Use **Share link**, **Share image** or **Save image** to post it, text it, or print it for your station.

Your page lives at mova-beauty.co/a/your-link. One code works for every place you work.

> tip: Put your link in your Instagram bio so clients can book themselves any time.

--- edit-your-page
title: Edit your page, photos and looks
topic: account
screens: profile
keywords: profile, cover photo, looks, portfolio, about, specialties, change link, book this look
path: settings/profile
order: 20
summary: Update what clients see, and link looks to services.

Go to **Settings › Profile, photo & looks › Edit profile** to change your photos, display name, specialties, About you, contact details and your link.

**Looks** are your portfolio photos. In **Manage looks**, upload, show, hide or delete a look. Link a look to a service and clients get a **Book this look** button.

Tap **Preview** to see your page as clients do.

> note: Changing your link breaks links and QR codes you've already shared, so Mova warns you first.

--- plans-and-trial
title: Plans and the free trial
topic: account
screens: plan, settings
keywords: plan, upgrade, downgrade, cancel plan, trial, free trial, pro, ai growth, price
path: settings/plan
order: 30
summary: What each plan includes, and how the 30-day AI + Growth trial works.

See and change your plan in **Settings › Plan**. Plans are billed monthly through Stripe, and you can switch or cancel any time.

- **Free:** $0 a month, 1.5% Mova fee on card payments.
- **Pro:** $19 a month, 1.0% fee. Adds marketing, Google Calendar sync, public reviews and advanced reports.
- **AI + Growth:** $39 a month, 0.75% fee. Adds the AI Revenue Center, Concierge and PricePilot.

**Free trial:** new stylists can try AI + Growth free for 30 days. You add a card and nothing is charged that day. Mova reminds you a week before it ends.

> note: If a feature isn't in your plan, you'll see a lock. Nothing is deleted, and it all comes back when you unlock.

--- export-or-close-account
title: Download your data or close your account
topic: account
screens: privacy, settings
keywords: export data, download data, delete account, close account, cancel mova
path: settings/privacy
order: 40
summary: Download a copy of your business records, or close your account.

Go to **Settings › Privacy & data**.

- **Export business data** downloads your business information, appointments, clients, consents and notes.
- **Request account deletion** closes your account. Export what you need first.

On a paid plan, you keep access until the end of the period you've paid for. On Free, your account and booking page switch off right away.
