import 'dotenv/config';
import { getAuth } from 'firebase-admin/auth';
import { FieldValue, getFirestore } from 'firebase-admin/firestore';
import { getFirebaseAdminApp, hasAdminServiceAccountCredentials } from '../server/auth.js';
import { ALL_PERMISSIONS, INITIAL_SUPER_ADMIN_EMAIL } from '../server/permissions.js';

async function main() {
  const args = process.argv.slice(2);
  const shouldInvite = args.includes('--invite');
  const emailFlagIndex = args.indexOf('--email');
  const targetEmail = (
    emailFlagIndex !== -1 && args[emailFlagIndex + 1]
      ? args[emailFlagIndex + 1]
      : INITIAL_SUPER_ADMIN_EMAIL
  )
    .trim()
    .toLowerCase();

  if (targetEmail !== INITIAL_SUPER_ADMIN_EMAIL && !args.includes('--additional-super-admin')) {
    console.error(
      `[Provision] Refusing to provision non-initial email (${targetEmail}) without --additional-super-admin.`
    );
    process.exit(1);
  }

  if (!hasAdminServiceAccountCredentials()) {
    console.error(
      [
        '[Provision] Firebase Admin service account credentials are required.',
        'Set FIREBASE_SERVICE_ACCOUNT_JSON (raw JSON string) or GOOGLE_APPLICATION_CREDENTIALS (path to JSON key)',
        'in your environment before running this script.',
      ].join('\n')
    );
    process.exit(1);
  }

  const app = getFirebaseAdminApp();
  const auth = getAuth(app);
  const db = getFirestore(app);

  let userRecord;
  try {
    userRecord = await auth.getUserByEmail(targetEmail);
  } catch (err) {
    const code = (err as { code?: string })?.code ?? '';
    if (code !== 'auth/user-not-found') {
      throw err;
    }

    if (!shouldInvite) {
      console.error(
        [
          `[Provision] Firebase Authentication user "${targetEmail}" does not exist yet.`,
          'Sign in once via Google / Email in CounselIQ and verify the email, OR re-run with:',
          '  npx tsx scripts/provision-super-admin.ts --invite',
          'to create the account and generate a password setup link.',
        ].join('\n')
      );
      process.exit(1);
    }

    userRecord = await auth.createUser({
      email: targetEmail,
      displayName: 'Syed Danish (Super Admin)',
      emailVerified: false,
      disabled: false,
    });
    const resetLink = await auth.generatePasswordResetLink(targetEmail);
    console.log(
      [
        `[Provision] Created Firebase user uid=${userRecord.uid} for ${targetEmail}.`,
        'Password setup link (single-use, treat as sensitive):',
        resetLink,
        'After verifying email ownership and signing in, re-run without --invite to grant super_admin claims.',
      ].join('\n')
    );
    process.exit(0);
  }

  if (!userRecord.emailVerified) {
    console.error(
      [
        `[Provision] Refusing to grant super_admin to ${targetEmail} (uid=${userRecord.uid}): email is NOT verified.`,
        'Verify the email address in Firebase Authentication first, then re-run this script.',
      ].join('\n')
    );
    process.exit(1);
  }

  if (userRecord.disabled) {
    console.error(
      `[Provision] Refusing to grant super_admin to ${targetEmail} (uid=${userRecord.uid}): account is disabled.`
    );
    process.exit(1);
  }

  const existingClaims = userRecord.customClaims ?? {};
  const nextClaims = {
    ...existingClaims,
    role: 'super_admin',
    disabled: false,
  };

  await auth.setCustomUserClaims(userRecord.uid, nextClaims);

  const isInitialProtected = targetEmail === INITIAL_SUPER_ADMIN_EMAIL;
  await db.doc(`users/${userRecord.uid}`).set(
    {
      uid: userRecord.uid,
      email: userRecord.email ?? targetEmail,
      displayName: userRecord.displayName || 'Super Admin',
      role: 'super_admin',
      permissions: [...ALL_PERMISSIONS],
      status: 'active',
      emailVerified: true,
      isProtectedInitialSuperAdmin: isInitialProtected,
      provisionedAt: FieldValue.serverTimestamp(),
      updatedAt: FieldValue.serverTimestamp(),
    },
    { merge: true }
  );

  await db.collection('auditLogs').add({
    actorUid: 'system-cli',
    actorEmail: 'system-cli@local',
    actorRole: 'system',
    action: 'SUPER_ADMIN_PROVISIONED',
    targetType: 'user',
    targetId: userRecord.uid,
    targetLabel: userRecord.email ?? targetEmail,
    status: 'success',
    requestId: 'cli-provision',
    before: { role: existingClaims.role ?? null },
    after: {
      role: 'super_admin',
      isProtectedInitialSuperAdmin: isInitialProtected,
    },
    timestamp: FieldValue.serverTimestamp(),
  });

  const verifiedRecord = await auth.getUser(userRecord.uid);
  console.log(
    JSON.stringify(
      {
        status: 'ok',
        uid: verifiedRecord.uid,
        email: verifiedRecord.email,
        emailVerified: verifiedRecord.emailVerified,
        customClaims: verifiedRecord.customClaims,
        isProtectedInitialSuperAdmin: isInitialProtected,
        message: 'Super Admin provisioned. Have the user sign out and back in (or refresh token) to activate new claims.',
      },
      null,
      2
    )
  );
}

main().catch((err) => {
  console.error('[Provision] Fatal error:', err instanceof Error ? err.message : err);
  process.exit(1);
});
