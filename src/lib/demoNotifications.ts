export type DemoNotificationType = 'vaccine' | 'milestone';

export interface DemoNotificationPayload {
  type: DemoNotificationType;
  childName?: string;
  childAge?: string;
  itemTitle?: string;
  dueDate?: string;
  achievedDate?: string;
  recommendedWindow?: string;
  diseaseProtected?: string;
  category?: string;
  description?: string;
  triggerSource?: 'profile-demo' | 'vaccine-card' | 'milestone-check';
}

export interface DemoNotificationStatus {
  emailConfigured: boolean;
  guestRecipientConfigured: boolean;
  ready: boolean;
}

export interface DemoNotificationSendResult {
  sent: boolean;
  needsConfig?: boolean;
  rateLimited?: boolean;
  message: string;
}

export const SAMPLE_VACCINE_NOTIFICATION: DemoNotificationPayload = {
  type: 'vaccine',
  childName: 'Ashwath',
  childAge: '2y 6m',
  itemTitle: 'MMR-2 & DTaP Booster',
  recommendedWindow: '15–18 Months / Catch-up Window',
  dueDate: new Date(Date.now() + 7 * 24 * 60 * 60 * 1000).toLocaleDateString('en-IN', {
    day: 'numeric',
    month: 'long',
    year: 'numeric',
  }),
  diseaseProtected: 'Measles, Mumps, Rubella, Diphtheria, Tetanus & Pertussis',
  category: 'Recommended · IAP Schedule',
  description:
    'A gentle heads-up one week ahead of the upcoming immunization visit. Please bring your child’s immunization card and check in with your pediatrician if your child has a fever or cold.',
  triggerSource: 'profile-demo',
};

export const SAMPLE_MILESTONE_NOTIFICATION: DemoNotificationPayload = {
  type: 'milestone',
  childName: 'Ananya',
  childAge: '3 months',
  itemTitle: 'Social Smile & Head Control During Tummy Time',
  achievedDate: new Date().toLocaleDateString('en-IN', {
    day: 'numeric',
    month: 'long',
    year: 'numeric',
  }),
  category: 'Social & Motor Development',
  description:
    'What a wonderful milestone! Responding with joyful smiles and lifting the head steadily during tummy time shows strong bonding, visual tracking, and neck muscle development.',
  triggerSource: 'profile-demo',
};

export async function getDemoNotificationStatus(): Promise<DemoNotificationStatus> {
  try {
    const res = await fetch('/api/demo-notifications/status');
    if (!res.ok) {
      return { emailConfigured: false, guestRecipientConfigured: false, ready: false };
    }
    const data = await res.json();
    const emailConfigured = Boolean(data?.emailConfigured);
    const guestRecipientConfigured = Boolean(data?.guestRecipientConfigured);
    return {
      emailConfigured,
      guestRecipientConfigured,
      ready: emailConfigured && guestRecipientConfigured,
    };
  } catch {
    return { emailConfigured: false, guestRecipientConfigured: false, ready: false };
  }
}

export async function previewDemoNotification(
  payload: DemoNotificationPayload
): Promise<{ subject: string; html: string } | null> {
  try {
    const res = await fetch('/api/demo-notifications/preview', {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify(payload),
    });
    if (!res.ok) return null;
    const data = await res.json();
    if (typeof data?.html === 'string' && typeof data?.subject === 'string') {
      return { subject: data.subject, html: data.html };
    }
    return null;
  } catch {
    return null;
  }
}

export async function sendDemoNotification(
  payload: DemoNotificationPayload
): Promise<DemoNotificationSendResult> {
  try {
    const res = await fetch('/api/demo-notifications/send', {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify(payload),
    });
    const data = await res.json().catch(() => ({}));
    if (res.status === 429) {
      return {
        sent: false,
        rateLimited: true,
        message: data?.message || 'Too many demo emails sent recently. Please wait a few minutes and try again.',
      };
    }
    if (res.status === 503 || data?.needsConfig) {
      return {
        sent: false,
        needsConfig: true,
        message:
          data?.message ||
          'Email delivery is not configured yet. Add SMTP credentials and the hidden demo recipient in Secrets to send real emails.',
      };
    }
    if (!res.ok || !data?.sent) {
      return {
        sent: false,
        message: data?.message || 'Could not send notification email right now. Please try again shortly.',
      };
    }
    return {
      sent: true,
      message: data?.message || 'Email notification sent to the private demo inbox.',
    };
  } catch {
    return {
      sent: false,
      message: 'Network error while attempting to send notification email.',
    };
  }
}
