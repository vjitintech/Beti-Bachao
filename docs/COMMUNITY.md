# Volunteer & community release

What these features do, how each one works, and where its rules live. They are additive: SOS, trips, Khoj and every existing screen behave exactly as before.

| Feature | For | Where | Rules (code) |
|---|---|---|---|
| Safe Spots | Women see; volunteers propose; admin approves | Home → Safe Spots · Volunteer → Care requests · Admin → Community → Safe Spots | `public/core/care.js` |
| Safe Wait | Women ask; trained volunteers stay with her | Home → Safe Wait · Volunteer → Care requests | `public/core/care.js` |
| Report with a Buddy | Women ask; trained volunteers help | Home → Report with a Buddy · Volunteer → Care requests | `public/core/care.js` |
| Volunteer badges and gender | Admin | Admin → Community → Volunteer badges | `public/core/care.js` |
| Discord link | Verified volunteers only | Volunteer screen · Admin → Community → Discord | `public/core/community.js` |
| Programs and paid tasks | Women, volunteers or both | Programs · Admin → Community → Programs | `public/core/community.js` |
| Money-Hunt drills | Admin runs; volunteers respond | Admin → Community → Money-Hunt · Volunteer → Money-Hunt | `public/core/community.js` |
| Sponsors and winners | Public | Website home page and `/partners` | `public/core/community.js` |
| Brand promotions and offers | Brands submit; admin reviews; women/volunteers see | `/partners` · Offers · profile banner · Admin → Community → Promotions | `public/core/community.js` |

## Badges: ticked at registration, confirmed on the video call
1. **What volunteers tick:** on the "Become a verified volunteer" screen (or later under Care requests → Apply for more badges), volunteers can tick:
   - their gender
   - "I work at a 24×7 pharmacy", with its name, address and location (the pharmacy is proposed as a Safe Spot)
   - "I can stay with a woman waiting alone" (Safe Wait)
   - which reporting help they know: Zero FIR / police, cyber crime portal / 1930, hospital, One Stop Centre / 181
2. **What the admin does:** Admin → Community → Volunteer badges lists each application with 2–3 questions per item and what a good answer covers. The admin asks them on the video verification call and ticks only what was answered well.
3. **What confirming does:**
   - **Safe Wait** confirmed: the Safe Wait badge.
   - **Any reporting type** confirmed: the Buddy badge, and that volunteer only gets requests of the confirmed types ("just help me understand" goes to every buddy).
   - **Pharmacy** confirmed: the pharmacy becomes a live Safe Spot.
4. **When a woman reports feeling unsafe** with a volunteer (after an SOS or a buddy visit), that volunteer's Safe Wait and Buddy badges are removed at once and the admin is alerted.

## Safe Spots (verified 24x7 pharmacies only)
- **Who can list a spot:** only pharmacies open 24 hours, 7 days, whose owner or manager has agreed that a woman may wait inside.
- **Verifying:** the admin's approval is the verification. A pharmacy the admin adds (or imports from CSV) is shown to women at once.
- **Proposing:** a volunteer standing within 100 m can propose a pharmacy with a shop-front photo; it is shown to women once the admin approves it.
- **Flags:** 2 reports ("closed", "refused to help") hide the spot until the admin approves it again. The admin can also withdraw approval or hide a spot.

## Safe Wait (replaces Night Drop)
1. She picks a time (15/30/45/60 min) and how she wants a volunteer: on a call, in person, or none (timer only).
2. **Who is asked:** volunteers with the Safe Wait badge within 3 km. Women volunteers are asked first; if she allowed it, men are asked after 90 seconds.
3. **What the volunteer sees:** the first volunteer to accept sees her first name and live location for this wait only. The two talk through in-app messages; neither sees the other's phone number.
4. **When the time is up:** she is asked "Are you safe?". No answer in 2 minutes starts a normal SOS with her last location.
5. **If nobody accepts:** after 5 minutes with no volunteer, operators are told.
6. A volunteer on a Safe Wait still receives SOS alerts. A real SOS always comes first.

## Report with a Buddy (replaces Give a Complaint)
- **Asking:** she chooses police / One Stop Centre / cyber / hospital / just understanding, by phone or in person, the language, a time, and women-only (the default). The official steps for her choice are shown before a buddy is matched.
- **Who sees what:** volunteers with the Buddy badge are asked (within 25 km for in-person requests). Her note and meeting place are shown only to the buddy who accepts.
- **Rules for buddies:** meetings happen only at the office itself or a public place. Buddies never take a statement or give legal advice.
- **After the meeting:** both mark it done, then she rates the buddy and can confidentially report feeling unsafe.

## Money-Hunt drills
1. **Starting:** the admin goes to a chosen place and taps **Start Money-Hunt** (Admin → Community). This is not the normal SOS button: that button would make his phone text family and call police.
2. **What volunteers see:** an alert that looks exactly like a real SOS. Their screens never carry a drill marker. Operators see "MONEY-HUNT DRILL".
3. **What a drill never does:**
   - text family or contacts
   - call or text police
   - dial 112
   - re-alert operators
   - count in impact numbers

   Each of these is covered by a test.
4. **Confirming arrivals:** the admin confirms each arriving volunteer in person. Their phone must be within 150 m. They are then told it was a drill.
5. **Winners:** the first arrival wins. Anyone who arrives within 2 minutes of the first shares the prize equally.
6. **Cancelling and ending:** a real SOS within 10 km cancels a drill at once and frees its volunteers. A drill ends by itself after 30 minutes.
7. **Payment:** sponsors pay winners directly (UPI or bank). The admin marks the payment paid with its reference, and the winner confirms they received it.
8. **Public thanks:** winners choose how they are thanked: first name and district by default, or their full name and social handle if they opt in. The social media kit (image + caption) is made only with consent.

## Programs and paid tasks
- **Creating:** the admin creates a program for women, volunteers or both, either in person (venue and map pin) or virtual (meeting link).
- **Before the program:** the meeting link appears only to people who RSVP'd, 30 minutes before the start. Reminders go out 1 day and 1 hour before.
- **After the program:** attending a training program can award the Safe Wait or Buddy badge.
- **Paid tasks** (e.g. "test the app and fill the feedback form — ₹250"):
  1. A person joins and submits the task.
  2. The admin approves it.
  3. The admin marks it paid with the UPI/bank reference.
  4. Earnings show in the person's Programs page.

## Brand promotions, offers and affiliate ads
- **How brands submit:** on the website page **/partners** using a normal form (company, contact details, campaign, photos, video link, audience, placement, dates). The browser sends it to the server as JSON. Sponsors use the same page.
- **Blocked categories:** alcohol, tobacco, betting, dating, weapons, instant loans, fairness products, adult content.
- **Review and going live:** the admin approves, asks for changes or rejects. An approved promotion goes live only once marked **Paid** (or by admin override), between its dates.
- **Where it shows:** the Offers section, or one profile banner, to women, volunteers or both. Every promotion is labelled "Sponsored", and affiliate links say "Beti Bachao may earn a commission".
- **Where it never shows:** SOS, Safe Wait, Safe Spots, Khoj or any emergency screen.
- **What brands get:** only total views and clicks (status check at /partners with their reference and email). Images are re-hosted on our server, and no outside tracking code is ever loaded.
