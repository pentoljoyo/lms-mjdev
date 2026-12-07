# Security Specification & Payload-First TDD (`Cendekia LMS`)

## 1. Data Invariants & Master Source of Truth

1. **Identity & PII Isolation**: Public `/users/{userId}` documents contain only non-sensitive display metadata (`uid`, `displayName`, `photoURL`, `bio`). Private PII (`email`) is strictly isolated in `/users/{userId}/private/info`, readable only by the owner (`request.auth.uid == userId`) or the verified platform admin.
2. **Course Ownership (Master Source of Truth)**: A `Course` at `/courses/{courseId}` stores an immutable `instructorId` set to `request.auth.uid` upon creation. Only the `instructorId` (or verified admin) can mutate course metadata, add/edit/delete modules, add/edit/delete quizzes, or delete student submissions.
3. **Enrollment & Progress Gate**: A student cannot submit a quiz (`QuizSubmission`) unless they are enrolled in `/courses/{courseId}/enrollments/{request.auth.uid}` (or are the instructor/admin), and `instructorId` on the submission must match the parent course's `instructorId`.
4. **Immutable Graded Submissions**: Once a `QuizSubmission` is created with `status: 'graded'`, it is terminally locked (`allow update: if false`). Students cannot alter past scores.
5. **Atomic Forum Replies**: Creating a `ThreadReply` at `/courses/{courseId}/threads/{threadId}/replies/{replyId}` must atomically increment `replyCount` by `1` on the parent thread using `getAfter(...)`.
6. **Verified Auth & Server Timestamps**: All writes require `request.auth != null && request.auth.token.email_verified == true`. All `createdAt`, `enrolledAt`, `submittedAt`, and `updatedAt` timestamps must equal `request.time`.

## 2. The "Dirty Dozen" Attack Payloads (All Must Result in `PERMISSION_DENIED`)

1. **PII Leak Read**: Unrelated signed-in user attempts `get` on `/users/victim_uid/private/info`.
2. **Shadow Field Injection on Profile**: User creates `/users/uid` with extra ghost field `isAdmin: true`.
3. **Course Ownership Spoofing**: Attacker creates `/courses/c1` setting `instructorId: "victim_uid"`.
4. **Path/ID Poisoning**: Attacker writes `/courses/invalid..id$$123` or 2KB string ID.
5. **Unverified Email Spoofing**: User with `email: "wingkingsafitri@gmail.com"` and `email_verified: false` attempts admin update/delete.
6. **Unauthorized Module Creation**: Non-instructor student attempts to create `/courses/c1/modules/m1`.
7. **Orphaned Submission**: User creates `/courses/nonexistent/submissions/s1` or without enrolling in `/courses/c1`.
8. **Score Tampering (Terminal State Lock)**: Student attempts `update` on their existing `/courses/c1/submissions/s1` to change `score` from `40` to `100`.
9. **Blanket User List Scraping**: Signed-in user attempts `list` on `/users`.
10. **Non-Atomic Reply Desync**: User creates `/courses/c1/threads/t1/replies/r1` without incrementing parent thread `replyCount` in the same batch.
11. **Client Timestamp Forgery**: User creates `/courses/c1/threads/t1` with backdated `createdAt` (`!= request.time`).
12. **Privilege Escalation via Thread Pinning**: Non-instructor student attempts to create a thread with `isPinned: true` or update `isPinned` on another user's thread.
