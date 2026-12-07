/**
 * Security Rules Verification Suite (Dirty Dozen Invariants)
 * Verifies static schema constraints and rule logic against security_spec.md.
 */
import fs from 'node:fs';
import path from 'node:path';
import assert from 'node:assert/strict';

const rulesPath = path.resolve(process.cwd(), 'firestore.rules');
const rulesContent = fs.readFileSync(rulesPath, 'utf8');

// 1. Default deny catch-all must be present
assert.match(rulesContent, /match \/\{document=\*\*\}\s*\{\s*allow read, write: if false;\s*\}/);

// 2. Email verified check must be enforced on writes and admin check
assert.match(rulesContent, /request\.auth\.token\.email_verified == true/);

// 3. No blanket list on users or private PII
assert.match(rulesContent, /match \/users\/\{userId\}[\s\S]*?allow list: if false;/);
assert.match(rulesContent, /match \/private\/\{docId\}[\s\S]*?allow get: if isValidId\(userId\) && docId == 'info' && \(isOwner\(userId\) \|\| isAdmin\(\)\);/);

// 4. Terminal state lock on submissions (no updates allowed)
assert.match(rulesContent, /match \/submissions\/\{submissionId\}[\s\S]*?allow update: if false;/);

// 5. Atomic replyCount check via getAfter on replies
assert.match(rulesContent, /getAfter\(\/databases\/\$\(database\)\/documents\/courses\/\$\(courseId\)\/threads\/\$\(threadId\)\)\.data\.replyCount/);

// 6. Strict keys hasAll + hasOnly checks and isValidId path hardening
assert.match(rulesContent, /function isValidId\(id\)/);
assert.match(rulesContent, /function isValidCourse\(data\)/);
assert.match(rulesContent, /function isValidEnrollment\(data\)/);
assert.match(rulesContent, /function isValidModule\(data\)/);
assert.match(rulesContent, /function isValidQuiz\(data\)/);
assert.match(rulesContent, /function isValidSubmission\(data\)/);
assert.match(rulesContent, /function isValidThread\(data\)/);
assert.match(rulesContent, /function isValidReply\(data\)/);
assert.match(rulesContent, /function isValidCertificate\(data\)/);

// 7. Terminal state lock on certificates & no list on certificateRegistry
assert.match(rulesContent, /match \/certificates\/\{userId\}[\s\S]*?allow update: if false;/);
assert.match(rulesContent, /match \/certificateRegistry\/\{serialCode\}[\s\S]*?allow list: if false;/);

// 8. No get()/exists() inside allow list blocks
const listBlocks = [...rulesContent.matchAll(/allow list:[^;]+;/g)].map((m) => m[0]);
for (const block of listBlocks) {
  assert.ok(!block.includes('get(') && !block.includes('exists('), `Found get/exists in allow list: ${block}`);
}

// 9. Certificate layout & safe background URL validation present on courses
assert.match(rulesContent, /certificateLayout in \['classic_frame', 'editorial_split', 'minimal_executive'\]/);
assert.match(rulesContent, /certificateBackgroundStyle in \['clean_paper', 'warm_parchment', 'slate_editorial', 'navy_prestige', 'custom_image'\]/);
assert.match(rulesContent, /certificateBackgroundUrl\.matches\('\^\(\/src\/assets\/images\/\|https:\/\/\)\.\*'\)/);
assert.match(rulesContent, /certificateAccentColor\.matches\('\^#\[0-9a-fA-F\]\{6\}\$'\)/);

// 10. Google Drive Assignment & Submission validation
assert.match(rulesContent, /function isValidAssignment\(data\)/);
assert.match(rulesContent, /function isValidAssignmentSubmission\(data\)/);
assert.match(rulesContent, /driveViewUrl\.matches\('\^https:\/\/\(drive\|docs\)\\\\\.google\\\\\.com\/\.\*'\)/);
assert.match(rulesContent, /match \/assignments\/\{assignmentId\}/);
assert.match(rulesContent, /match \/assignmentSubmissions\/\{submissionId\}/);

// 11. Admin-only App Settings validation
assert.match(rulesContent, /function isValidAppSettings\(data\)/);
assert.match(rulesContent, /match \/appSettings\/\{settingId\}[\s\S]*?allow list: if false;/);
assert.match(rulesContent, /match \/appSettings\/\{settingId\}[\s\S]*?allow create: if isAdmin\(\)/);
assert.match(rulesContent, /match \/appSettings\/\{settingId\}[\s\S]*?allow update: if isAdmin\(\)/);

// 12. Strict Admin allowlist & Course approval enforcement
assert.match(rulesContent, /function isValidAdminUser\(data\)/);
assert.match(rulesContent, /match \/adminUsers\/\{adminId\}[\s\S]*?allow list: if isAdmin\(\);/);
assert.match(rulesContent, /adminId != 'wingkingsafitri@gmail\.com'/);
assert.match(rulesContent, /function isCourseApproved\(data\)/);
assert.match(rulesContent, /incoming\(\)\.approvalStatus == 'pending'/);
assert.match(rulesContent, /approvalStatus in \['pending', 'approved', 'rejected', 'inactive'\]/);

// 13. Certificate logo, signature URL, signer title & QR toggle validation
assert.match(rulesContent, /certificateLogoUrl\.matches\('\^\(\/src\/assets\/images\/\|https:\/\/\)\.\*'\)/);
assert.match(rulesContent, /certificateSignatureUrl\.matches\('\^\(\/src\/assets\/images\/\|https:\/\/\)\.\*'\)/);
assert.match(rulesContent, /certificateQrEnabled is bool/);

console.log('All Dirty Dozen + Extended structural security rule assertions passed.');

