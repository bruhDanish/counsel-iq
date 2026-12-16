import nodemailer from 'nodemailer';

export interface InvitationMailResult {
  delivered: boolean;
  status: 'sent' | 'not_configured' | 'failed';
  provider: 'resend' | 'smtp' | 'none';
  errorMessage?: string;
}

function escapeHtml(text: string): string {
  return text
    .replace(/&/g, '&amp;')
    .replace(/</g, '&lt;')
    .replace(/>/g, '&gt;')
    .replace(/"/g, '&quot;')
    .replace(/'/g, '&#39;');
}

/**
 * Dispatches a CounselIQ account activation / invitation email without ever including plaintext temporary passwords.
 */
export async function sendInvitationEmail(params: {
  toEmail: string;
  recipientName: string;
  roleLabel: string;
  centerNames: string[];
  inviteUrl: string;
  invitedByEmail: string;
  expiresAtIso: string;
}): Promise<InvitationMailResult> {
  const safeName = params.recipientName.trim() || 'Counselor';
  const centersText = params.centerNames.length > 0 ? params.centerNames.join(', ') : 'Assigned Workspace';
  const expiryDate = new Date(params.expiresAtIso).toUTCString();

  const subject = 'You have been invited to CounselIQ Admissions Workspace';
  const textBody = [
    `Hello ${safeName},`,
    '',
    `An administrator (${params.invitedByEmail}) has provisioned your CounselIQ account.`,
    `Assigned Role: ${params.roleLabel}`,
    `Assigned Center(s): ${centersText}`,
    '',
    'To activate your account:',
    `1. Open your single-use activation link: ${params.inviteUrl}`,
    '2. Sign in with your email and the temporary password shared securely by your administrator.',
    '3. Set your new personal password on first login.',
    '4. After activation, you may also use "Continue with Google" with this same email address.',
    '',
    `This invitation expires on ${expiryDate}.`,
    '',
    '— CounselIQ Admissions Intelligence',
  ].join('\n');

  const htmlBody = `
    <div style="font-family: Inter, -apple-system, BlinkMacSystemFont, 'Segoe UI', sans-serif; max-width: 560px; margin: 0 auto; padding: 24px; background: #EAE9E3; color: #282823;">
      <div style="background: #F2F1EB; border: 1px solid #DAD9D1; border-radius: 10px; padding: 24px;">
        <div style="font-family: 'Space Mono', monospace; font-size: 18px; font-weight: 700; margin-bottom: 12px;">
          CounselIQ <span style="font-size: 11px; border: 1px solid #DAD9D1; padding: 2px 6px; border-radius: 4px;">AI</span>
        </div>
        <p style="font-size: 14px; line-height: 1.5; margin: 0 0 12px;">Hello <strong>${escapeHtml(safeName)}</strong>,</p>
        <p style="font-size: 14px; line-height: 1.5; margin: 0 0 16px;">
          An administrator (<strong>${escapeHtml(params.invitedByEmail)}</strong>) has provisioned your CounselIQ account.
        </p>
        <div style="background: #E9E8E1; border: 1px solid #DAD9D1; border-radius: 8px; padding: 12px 14px; font-size: 13px; margin-bottom: 18px;">
          <div><strong>Role:</strong> ${escapeHtml(params.roleLabel)}</div>
          <div style="margin-top: 4px;"><strong>Center(s):</strong> ${escapeHtml(centersText)}</div>
        </div>
        <p style="font-size: 13px; color: #626159; line-height: 1.5; margin: 0 0 18px;">
          Open the activation link below, sign in using your email and the temporary password provided by your administrator, and set your new password to unlock the workspace.
        </p>
        <a href="${escapeHtml(params.inviteUrl)}" style="display: inline-block; background: #171717; color: #F5F4F0; text-decoration: none; font-family: 'Space Mono', monospace; font-size: 12px; font-weight: 700; padding: 12px 18px; border-radius: 8px;">
          Activate CounselIQ Account
        </a>
        <p style="font-size: 11px; color: #626159; margin-top: 18px; word-break: break-all;">
          Or copy link: ${escapeHtml(params.inviteUrl)}
        </p>
        <p style="font-size: 11px; color: #626159; margin-top: 8px;">
          Expires: ${escapeHtml(expiryDate)}
        </p>
      </div>
    </div>
  `;

  // 1. Resend HTTPS API if configured
  const resendKey = process.env.RESEND_API_KEY?.trim();
  const resendFrom = process.env.EMAIL_FROM?.trim() || process.env.SMTP_FROM?.trim();
  if (resendKey && resendFrom) {
    try {
      const resp = await fetch('https://api.resend.com/emails', {
        method: 'POST',
        headers: {
          Authorization: `Bearer ${resendKey}`,
          'Content-Type': 'application/json',
        },
        body: JSON.stringify({
          from: resendFrom,
          to: [params.toEmail],
          subject,
          text: textBody,
          html: htmlBody,
        }),
      });
      if (!resp.ok) {
        const msg = await resp.text().catch(() => 'Resend API rejected request');
        return { delivered: false, status: 'failed', provider: 'resend', errorMessage: msg.slice(0, 200) };
      }
      return { delivered: true, status: 'sent', provider: 'resend' };
    } catch (err) {
      return {
        delivered: false,
        status: 'failed',
        provider: 'resend',
        errorMessage: err instanceof Error ? err.message : 'Resend dispatch error',
      };
    }
  }

  // 2. Standard SMTP transport via nodemailer if configured
  const smtpHost = process.env.SMTP_HOST?.trim();
  const smtpUser = process.env.SMTP_USER?.trim();
  const smtpPass = process.env.SMTP_PASS?.trim();
  const smtpPort = Number(process.env.SMTP_PORT || 587);
  const smtpFrom = process.env.SMTP_FROM?.trim() || smtpUser;

  if (smtpHost && smtpUser && smtpPass && smtpFrom) {
    try {
      const transporter = nodemailer.createTransport({
        host: smtpHost,
        port: smtpPort,
        secure: smtpPort === 465,
        auth: { user: smtpUser, pass: smtpPass },
      });
      await transporter.sendMail({
        from: smtpFrom,
        to: params.toEmail,
        subject,
        text: textBody,
        html: htmlBody,
      });
      return { delivered: true, status: 'sent', provider: 'smtp' };
    } catch (err) {
      return {
        delivered: false,
        status: 'failed',
        provider: 'smtp',
        errorMessage: err instanceof Error ? err.message : 'SMTP dispatch failed',
      };
    }
  }

  return {
    delivered: false,
    status: 'not_configured',
    provider: 'none',
    errorMessage: 'No outbound SMTP or Resend email credentials configured on server.',
  };
}
