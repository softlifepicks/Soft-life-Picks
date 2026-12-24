# SoftLifePicks Security Specification

## 1. Data Invariants
1. **RBAC Integrity**: Only a verified Super Admin (`team.monirretoucher@gmail.com` or active `super_admin` in `/users`) can assign or modify user roles, edit global website/SEO/homepage settings, or read/delete subscriber emails and contact messages.
2. **Article Ownership & Publication**: Authors can create and update only their own articles (`authorId == request.auth.uid`) and cannot alter `authorId`. Editors and Super Admins can manage all articles and media. Only `published` articles are publicly readable.
3. **PII Isolation**: `/users/{userId}`, `/subscribers/{subscriberId}`, and `/contactMessages/{messageId}` contain email PII and never allow public reads or blanket `isSignedIn()` reads.
4. **Affiliate Link Integrity**: Public visitors can read affiliate links and increment `clicks` by exactly `+1` on outbound clicks, without modifying `destinationUrl`, `label`, or `active`.
5. **Temporal & ID Integrity**: Every document ID matches `^[a-zA-Z0-9_-]+$` (`<= 128` chars), and `createdAt`/`updatedAt` timestamps are enforced via `request.time` with `createdAt` immutable on updates.

## 2. Dirty Dozen Adversarial Payloads
1. **Shadow Role Escalation**: Unprivileged user creates `/users/{uid}` with `role: "super_admin"` when no matching `/roleAssignments/{email}` exists -> `PERMISSION_DENIED`.
2. **Email Spoofing**: Token with `email: "team.monirretoucher@gmail.com"` and `email_verified: false` attempts admin write -> `PERMISSION_DENIED`.
3. **Unauthenticated Draft Scraping**: Anonymous visitor queries `/articles` without `where('status', '==', 'published')` -> `PERMISSION_DENIED`.
4. **Cross-Author Article Tampering**: User with role `author` updates an article where `existing().authorId != request.auth.uid` -> `PERMISSION_DENIED`.
5. **Shadow Field Injection**: Editor sends `isVerifiedAdmin: true` ghost field on `/articles/{id}` update -> `PERMISSION_DENIED`.
6. **ID Poisoning**: Attacker creates `/subscribers/` with 500-char ID or slashes -> `PERMISSION_DENIED`.
7. **PII Blanket Scrape**: Authenticated `author` attempts `list` on `/subscribers` or `/contactMessages` -> `PERMISSION_DENIED`.
8. **Affiliate URL Hijack**: Anonymous user attempts `update` on `/affiliateLinks/{id}` changing `destinationUrl` alongside `clicks` -> `PERMISSION_DENIED`.
9. **Click Inflation Jump**: Anonymous user attempts `update` on `/affiliateLinks/{id}` setting `clicks: existing().clicks + 500` -> `PERMISSION_DENIED`.
10. **Contact Pre-Marked Read**: Anonymous visitor submits `/contactMessages/{id}` with `read: true` -> `PERMISSION_DENIED`.
11. **Timestamp Backdating**: Author creates `/articles/{id}` with client-forged `createdAt` not equal to `request.time` -> `PERMISSION_DENIED`.
12. **Author Hijack on Update**: Author updates own article and attempts to reassign `authorId` to another UID -> `PERMISSION_DENIED`.
