# Khoj — find a missing child

Khoj is part of Beti Bachao. A parent or guardian reports a missing child. Verified volunteers then search alongside the police and Childline.

## Flow

| Phase | Who | What happens |
|---|---|---|
| Report (0–2 min) | Parent | They add the child's photo, where and when the child was last seen, clothes, any vehicle, and the FIR number if they have one. Their phone is verified by OTP when SMS is on. |
| Police told (automatic) | Server | The police station nearest the last-seen point (within 50 km) gets an SMS straight away. |
| Review (target under 3 min) | Operator | The operator calls the parent back, then approves or rejects. A false report can be rejected and the reporter blocked. If nobody reviews within 3 min, every operator and admin is paged again. |
| Search (automatic) | Server | Alerts go to verified volunteers. The radius grows with time since the child was last seen: 30 → 60 → 100 → 150 → 250 km. Volunteers at railway stations, bus stands, toll plazas and highways are alerted one stage ahead. |
| FIR rule (automatic) | Server | Six hours after approval, alerts pause if there is still no FIR number and no confirmed police involvement. They resume when either is added. |
| Sighting | Volunteer | The volunteer sends their location, the vehicle number, direction of travel, how sure they are, and a photo if it is safe to take one. Volunteers never approach anyone. |
| Confirm | Operator | The operator compares the photos (an optional AI similarity score is advisory only) and confirms or dismisses the sighting. On confirm, the police station nearest the sighting is texted, the family and police accounts are told, and volunteers around the sighting and further along its direction are alerted. |
| Recovery | Police / operator | The child is marked recovered. Volunteers are told to stand down. |
| Close | Parent + operator | The parent confirms with OTP and a reunion photo, then the operator closes the case. If a teen left by choice, the family is told only "safe". |
| Cleanup (automatic) | Server | 30 days after closing, photos and personal details are deleted. Anonymous numbers are kept. |

## Roles
- **Police**: the admin creates these accounts (Admin → Staff → "Police (Khoj view)"). Police sign in with two-step login. They see every non-rejected case and can add the FIR, mark "police on the way" and mark the child "recovered". They cannot approve reports.
- **Volunteers**: see only the child's first name, the photo, and the details needed to search. They never see the parent's phone number or the FIR. Each time they view a photo, it is logged.

## Settings (Render environment)
- `MSG91_TEMPLATE_MISSING`, `MSG91_TEMPLATE_SIGHTING`: DLT-approved templates for police SMS (text in `server/sms.js`). The Khoj OTP uses `MSG91_TEMPLATE_OTP`.
- `AI_VISION_MODEL` (optional): a vision model on the `AI_BASE_URL` endpoint, used for the photo-similarity hint.
