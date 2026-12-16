function escapeHtml(value: string): string {
  return String(value)
    .replace(/&/g, '&amp;')
    .replace(/</g, '&lt;')
    .replace(/>/g, '&gt;')
    .replace(/"/g, '&quot;')
    .replace(/'/g, '&#39;');
}

export interface RenderedEmailTemplate {
  subject: string;
  text: string;
  html: string;
}

function wrapLayout(title: string, badge: string, bodyHtml: string): string {
  return `<!DOCTYPE html>
<html lang="en">
<head>
  <meta charset="UTF-8" />
  <meta name="viewport" content="width=device-width, initial-scale=1.0" />
  <title>${escapeHtml(title)}</title>
</head>
<body style="margin:0;padding:0;background-color:#f8fafc;font-family:-apple-system,BlinkMacSystemFont,'Segoe UI',Roboto,Helvetica,Arial,sans-serif;color:#0f172a;">
  <table role="presentation" width="100%" cellspacing="0" cellpadding="0" style="padding:32px 16px;">
    <tr>
      <td align="center">
        <table role="presentation" width="100%" cellspacing="0" cellpadding="0" style="max-width:560px;background:#ffffff;border:1px solid #e2e8f0;border-radius:16px;overflow:hidden;">
          <tr>
            <td style="background:#0f172a;padding:24px 28px;color:#ffffff;">
              <span style="display:inline-block;padding:4px 10px;background:#ea580c;color:#ffffff;border-radius:999px;font-size:11px;font-weight:700;letter-spacing:0.06em;text-transform:uppercase;">
                ${escapeHtml(badge)}
              </span>
              <h1 style="margin:12px 0 0;font-size:20px;font-weight:800;line-height:1.3;">${escapeHtml(title)}</h1>
            </td>
          </tr>
          <tr>
            <td style="padding:28px;font-size:14px;line-height:1.65;color:#334155;">
              ${bodyHtml}
            </td>
          </tr>
          <tr>
            <td style="padding:18px 28px;background:#f8fafc;border-top:1px solid #e2e8f0;font-size:12px;color:#64748b;">
              Chicken Stall Management SaaS &bull; Centralized Licensing &amp; Subscription Services<br />
              If you did not initiate this request, you can safely ignore this message.
            </td>
          </tr>
        </table>
      </td>
    </tr>
  </table>
</body>
</html>`;
}

export const EmailTemplates = {
  adminLoginVerification(params: { name: string; otp: string; expiryMinutes: number }): RenderedEmailTemplate {
    const safeName = escapeHtml(params.name || 'Administrator');
    const safeOtp = escapeHtml(params.otp);
    return {
      subject: `Admin Login Verification Code: ${params.otp}`,
      text: [
        `Hello ${params.name || 'Administrator'},`,
        '',
        `Your one-time admin login verification code is: ${params.otp}`,
        `This code expires in ${params.expiryMinutes} minutes and can only be used once.`,
        '',
        'Never share this verification code with anyone.',
      ].join('\n'),
      html: wrapLayout(
        'Admin Sign-In Verification',
        'Security OTP',
        `<p style="margin-top:0;">Hello <strong>${safeName}</strong>,</p>
         <p>Use the one-time verification code below to access the Chicken Stall Admin Dashboard:</p>
         <div style="margin:24px 0;padding:18px;background:#fff7ed;border:1px dashed #fb923c;border-radius:12px;text-align:center;">
           <span style="font-family:monospace;font-size:32px;font-weight:800;letter-spacing:0.22em;color:#c2410c;">${safeOtp}</span>
         </div>
         <p style="margin-bottom:0;">This code expires in <strong>${params.expiryMinutes} minutes</strong> and works once. Never forward or share it.</p>`
      ),
    };
  },

  adminInvitation(params: {
    name: string;
    email: string;
    role: string;
    invitedBy: string;
    adminUrl: string;
  }): RenderedEmailTemplate {
    const roleLabel = params.role.replace(/_/g, ' ').toUpperCase();
    return {
      subject: 'Invitation to Chicken Stall Admin Dashboard',
      text: [
        `Hello ${params.name},`,
        '',
        `${params.invitedBy} has invited you as ${roleLabel} on the Chicken Stall Management SaaS Admin Dashboard.`,
        `Sign in using email OTP verification at: ${params.adminUrl}`,
        `Account Email: ${params.email}`,
      ].join('\n'),
      html: wrapLayout(
        'Administrator Access Granted',
        'Admin Invite',
        `<p style="margin-top:0;">Hello <strong>${escapeHtml(params.name)}</strong>,</p>
         <p><strong>${escapeHtml(params.invitedBy)}</strong> provisioned your account with role <strong>${escapeHtml(roleLabel)}</strong>.</p>
         <p>Sign in with email OTP verification using <code>${escapeHtml(params.email)}</code>:</p>
         <p style="margin:24px 0;">
           <a href="${escapeHtml(params.adminUrl)}" style="display:inline-block;padding:12px 20px;background:#ea580c;color:#ffffff;text-decoration:none;border-radius:10px;font-weight:700;">Open Admin Dashboard</a>
         </p>`
      ),
    };
  },

  customerEmailVerification(params: { otp: string; expiryMinutes: number }): RenderedEmailTemplate {
    const safeOtp = escapeHtml(params.otp);
    return {
      subject: `Verification Code ${params.otp} — Chicken Stall Licensing`,
      text: `Your 6-digit verification code is ${params.otp}. Valid for ${params.expiryMinutes} minutes.`,
      html: wrapLayout(
        'Verify Your Email Address',
        'Email Verification',
        `<p style="margin-top:0;">Enter this 6-digit verification code in Chicken Stall Manager to verify your email address:</p>
         <div style="margin:24px 0;padding:18px;background:#f1f5f9;border-radius:12px;text-align:center;">
           <span style="font-family:monospace;font-size:32px;font-weight:800;letter-spacing:0.22em;color:#0f172a;">${safeOtp}</span>
         </div>
         <p style="margin-bottom:0;">Valid for <strong>${params.expiryMinutes} minutes</strong>.</p>`
      ),
    };
  },

  subscriptionActivated(params: {
    customerName: string;
    planName: string;
    billingInterval: string;
    expiresAt: string;
  }): RenderedEmailTemplate {
    return {
      subject: `Subscription Activated: ${params.planName}`,
      text: `Hello ${params.customerName}, your ${params.planName} (${params.billingInterval}) subscription is now active through ${params.expiresAt}.`,
      html: wrapLayout(
        'Subscription Activated',
        'Active Plan',
        `<p style="margin-top:0;">Hello <strong>${escapeHtml(params.customerName)}</strong>,</p>
         <p>Your <strong>${escapeHtml(params.planName)}</strong> (${escapeHtml(params.billingInterval)}) subscription is now active.</p>
         <p><strong>Current Period Ends:</strong> ${escapeHtml(params.expiresAt)}</p>`
      ),
    };
  },

  subscriptionExpiringSoon(params: {
    customerName: string;
    planName: string;
    daysLeft: number;
    expiresAt: string;
  }): RenderedEmailTemplate {
    return {
      subject: `Action Required: ${params.planName} expires in ${params.daysLeft} day(s)`,
      text: `Hello ${params.customerName}, your ${params.planName} subscription expires on ${params.expiresAt} (${params.daysLeft} days left). Your local stall data remains safe on your device.`,
      html: wrapLayout(
        'Subscription Expiring Soon',
        'Renewal Reminder',
        `<p style="margin-top:0;">Hello <strong>${escapeHtml(params.customerName)}</strong>,</p>
         <p>Your <strong>${escapeHtml(params.planName)}</strong> subscription expires in <strong>${params.daysLeft} day(s)</strong> on <strong>${escapeHtml(params.expiresAt)}</strong>.</p>
         <p>Renew early to keep offline signed paid entitlements active. Your local shop data always stays safe on your device.</p>`
      ),
    };
  },

  subscriptionExpired(params: { customerName: string; planName: string; expiredAt: string }): RenderedEmailTemplate {
    return {
      subject: `Subscription Expired: ${params.planName}`,
      text: `Hello ${params.customerName}, your ${params.planName} plan expired on ${params.expiredAt}. Free plan core operations continue offline without data loss.`,
      html: wrapLayout(
        'Subscription Expired',
        'Expired',
        `<p style="margin-top:0;">Hello <strong>${escapeHtml(params.customerName)}</strong>,</p>
         <p>Your <strong>${escapeHtml(params.planName)}</strong> subscription expired on <strong>${escapeHtml(params.expiredAt)}</strong>.</p>
         <p>Essential Free Plan sales, stock, and expenses remain accessible on your device with zero data loss.</p>`
      ),
    };
  },

  subscriptionRenewed(params: {
    customerName: string;
    planName: string;
    newExpiresAt: string;
    note?: string;
  }): RenderedEmailTemplate {
    return {
      subject: `Subscription Extended / Renewed: ${params.planName}`,
      text: `Hello ${params.customerName}, your ${params.planName} subscription has been renewed/extended until ${params.newExpiresAt}.${params.note ? ` Note: ${params.note}` : ''}`,
      html: wrapLayout(
        'Subscription Renewed',
        'Renewed',
        `<p style="margin-top:0;">Hello <strong>${escapeHtml(params.customerName)}</strong>,</p>
         <p>Your <strong>${escapeHtml(params.planName)}</strong> subscription is now valid through <strong>${escapeHtml(params.newExpiresAt)}</strong>.</p>
         ${params.note ? `<p><strong>Details:</strong> ${escapeHtml(params.note)}</p>` : ''}`
      ),
    };
  },

  paymentConfirmation(params: {
    customerName: string;
    receiptNumber: string;
    amount: number;
    currency: string;
    planName: string;
    reference: string;
  }): RenderedEmailTemplate {
    return {
      subject: `Payment Receipt ${params.receiptNumber} — ${params.currency} ${params.amount}`,
      text: `Hello ${params.customerName}, we confirmed your payment of ${params.currency} ${params.amount} for ${params.planName}. Receipt: ${params.receiptNumber}, Reference: ${params.reference}.`,
      html: wrapLayout(
        'Payment Confirmed',
        'Payment Receipt',
        `<p style="margin-top:0;">Hello <strong>${escapeHtml(params.customerName)}</strong>,</p>
         <p>Your payment has been verified and applied to your account:</p>
         <ul style="padding-left:18px;margin:16px 0;">
           <li><strong>Plan:</strong> ${escapeHtml(params.planName)}</li>
           <li><strong>Amount:</strong> ${escapeHtml(params.currency)} ${params.amount}</li>
           <li><strong>Receipt Number:</strong> <code>${escapeHtml(params.receiptNumber)}</code></li>
           <li><strong>Reference:</strong> <code>${escapeHtml(params.reference)}</code></li>
         </ul>`
      ),
    };
  },

  paymentFailure(params: {
    customerName: string;
    planName: string;
    amount: number;
    currency: string;
    reason: string;
  }): RenderedEmailTemplate {
    return {
      subject: `Payment Not Approved / Failed — ${params.planName}`,
      text: `Hello ${params.customerName}, your payment of ${params.currency} ${params.amount} for ${params.planName} could not be processed/approved. Reason: ${params.reason}.`,
      html: wrapLayout(
        'Payment Requires Attention',
        'Payment Failed',
        `<p style="margin-top:0;">Hello <strong>${escapeHtml(params.customerName)}</strong>,</p>
         <p>Your payment attempt of <strong>${escapeHtml(params.currency)} ${params.amount}</strong> for <strong>${escapeHtml(params.planName)}</strong> was not completed or was rejected.</p>
         <p><strong>Reason:</strong> ${escapeHtml(params.reason)}</p>`
      ),
    };
  },

  localDataBackupEmail(params: {
    customerName: string;
    shopName: string;
    folder?: string;
    salesCount: number;
    expensesCount: number;
    stockCount: number;
    fileName: string;
    exportedAtIso: string;
  }): RenderedEmailTemplate {
    const folderTag = (params.folder || 'ChickenStallBackups').replace(/[\[\]]/g, '').trim() || 'ChickenStallBackups';
    return {
      subject: `[${folderTag}] ${params.shopName} — Local Backup (${params.exportedAtIso.slice(0, 10)})`,
      text: `Hello ${params.customerName}, attached is your local JSON backup for ${params.shopName} (${params.salesCount} sales, ${params.expensesCount} expenses, ${params.stockCount} stock entries) generated at ${params.exportedAtIso}. Restore anytime via Settings -> Restore from Backup JSON.`,
      html: wrapLayout(
        `Shop Backup — ${params.shopName}`,
        'Local Data Backup',
        `<p style="margin-top:0;">Hello <strong>${escapeHtml(params.customerName)}</strong>,</p>
         <p>Here is the requested JSON backup snapshot for <strong>${escapeHtml(params.shopName)}</strong>. Your shop sales, expenses, and stock records are <strong>not</strong> stored in our database—this archive was emailed directly from your device.</p>
         <ul style="padding-left:18px;margin:16px 0;">
           <li><strong>Backup File:</strong> <code>${escapeHtml(params.fileName)}</code></li>
           <li><strong>Sales Records:</strong> ${params.salesCount}</li>
           <li><strong>Expense Records:</strong> ${params.expensesCount}</li>
           <li><strong>Stock Days:</strong> ${params.stockCount}</li>
           <li><strong>Exported At (UTC):</strong> ${escapeHtml(params.exportedAtIso)}</li>
         </ul>
         <p style="margin-bottom:0;font-size:12px;color:#64748b;">To restore this backup later, download the attached JSON file and import it under <strong>Settings &rarr; Restore from Backup JSON</strong>.</p>`
      ),
    };
  },
};

