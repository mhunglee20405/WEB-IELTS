import { Injectable, Logger } from '@nestjs/common';
import { ConfigService } from '@nestjs/config';
import * as nodemailer from 'nodemailer';
import { join } from 'node:path';

const LOGO_CID = 'rise-logo@riseielts.com';

export interface SendMailOptions {
  to: string;
  subject: string;
  html: string;
  text?: string;
}

export interface RenderedEmail {
  subject: string;
  html: string;
  text: string;
}

export function escapeHtml(raw: unknown): string {
  return String(raw ?? '')
    .replace(/&/g, '&amp;')
    .replace(/</g, '&lt;')
    .replace(/>/g, '&gt;')
    .replace(/"/g, '&quot;')
    .replace(/'/g, '&#39;');
}

export function sanitizeHeaderText(raw: unknown): string {
  return String(raw ?? '').replace(/[\r\n]+/g, ' ').trim();
}

export function sanitizeHttpUrl(rawUrl: unknown): string {
  if (typeof rawUrl !== 'string') return '';
  const trimmed = rawUrl.trim();
  if (!trimmed) return '';
  try {
    const parsed = new URL(trimmed);
    if (parsed.protocol === 'http:' || parsed.protocol === 'https:') {
      return parsed.toString();
    }
    return '';
  } catch {
    return '';
  }
}

@Injectable()
export class MailService {
  private readonly logger = new Logger(MailService.name);
  private transporter: nodemailer.Transporter | null = null;
  private readonly fromName: string;
  private readonly fromAddress: string;
  private readonly isMockMode: boolean;

  constructor(private configService: ConfigService) {
    this.fromName = this.configService.get<string>('mail.fromName', 'IELTS LMS');
    this.fromAddress =
      this.configService.get<string>('mail.fromAddress', 'no-reply@example.com') ||
      'no-reply@example.com';

    const host = this.configService.get<string>('mail.host', '');
    const isTest = this.configService.get<string>('nodeEnv') === 'test';

    // In test environment or placeholder host, use mock transport to prevent network hangs
    this.isMockMode = isTest || !host || host === 'smtp.example.com';

    if (!this.isMockMode) {
      try {
        this.transporter = nodemailer.createTransport({
          host,
          port: this.configService.get<number>('mail.port', 587),
          secure: this.configService.get<boolean>('mail.secure', false),
          auth: {
            user: this.configService.get<string>('mail.user', ''),
            pass: this.configService.get<string>('mail.pass', ''),
          },
        });
      } catch (err: any) {
        this.logger.warn(`Failed to initialize SMTP transporter: ${err.message}. Running in mock mode.`);
        this.isMockMode = true;
      }
    }
  }

  /**
   * Render predefined templates with payload
   */
  renderTemplate(templateKey: string, payload: Record<string, any> = {}): RenderedEmail {
    const content = this.renderContent(templateKey, payload);
    return {
      ...content,
      html: `<div style="background:#fff;color:#111;padding:22px;text-align:left">
        <img src="cid:${LOGO_CID}" alt="RISE IELTS" width="160" style="display:block;width:160px;height:auto;margin:0 0 22px">
        ${content.html}
      </div>`,
    };
  }

  private renderContent(templateKey: string, payload: Record<string, any>): RenderedEmail {
    switch (templateKey) {
      case 'assignment-published': {
        const courseTitle = String(payload.courseTitle || 'Khóa học');
        const title = String(payload.title || 'Bài tập mới');
        const deadline = String(
          payload.deadlineAtVn || payload.deadlineAt || 'Xem chi tiết trên hệ thống',
        );
        const subject = sanitizeHeaderText(`[IELTS LMS] Có bài tập mới: ${title}`);
        const html = `
          <h2>Thông báo bài tập mới</h2>
          <p>Chào bạn,</p>
          <p>Lớp <strong>${escapeHtml(courseTitle)}</strong> vừa được giao bài tập mới: <strong>${escapeHtml(title)}</strong>.</p>
          <p>Hạn nộp: <strong>${escapeHtml(deadline)}</strong>.</p>
          <p>Vui lòng đăng nhập hệ thống để hoàn thành đúng hạn.</p>
        `;
        const text = `Lớp ${courseTitle} có bài tập mới: ${title}. Hạn nộp: ${deadline}.`;
        return { subject, html, text };
      }

      case 'assignment-overdue': {
        const title = String(payload.title || 'Bài tập');
        const subject = sanitizeHeaderText(`[IELTS LMS] Bài tập đã quá hạn: ${title}`);
        const html = `
          <h2>Cảnh báo: Bài tập quá hạn</h2>
          <p>Chào bạn,</p>
          <p>Bài tập <strong>${escapeHtml(title)}</strong> của bạn đã quá hạn nộp hiệu lực.</p>
          <p>Hệ thống đã ghi nhận <strong>1 điểm phạt</strong> vào sổ cái vi phạm deadline.</p>
          <p>Nếu bạn có lý do chính đáng, vui lòng gửi đơn xin gia hạn để giáo viên xem xét hỗ trợ.</p>
        `;
        const text = `Bài tập ${title} đã quá hạn nộp. Hệ thống đã ghi nhận 1 điểm phạt.`;
        return { subject, html, text };
      }

      case 'course-enrolled': {
        const courseTitle = String(payload.courseTitle || 'Khóa học IELTS');
        const subject = sanitizeHeaderText(
          `[IELTS LMS] Chào mừng bạn đến với khóa học ${courseTitle}`,
        );
        const html = `
          <h2>Thông báo ghi danh thành công</h2>
          <p>Chào bạn,</p>
          <p>Bạn đã được thêm vào khóa học: <strong>${escapeHtml(courseTitle)}</strong>.</p>
          <p>Hãy theo dõi lịch học và các bài tập được giao trên cổng học viên.</p>
        `;
        const text = `Bạn đã được thêm vào khóa học ${courseTitle}. Chúc bạn học tốt!`;
        return { subject, html, text };
      }

      case 'extension-reviewed': {
        const title = String(payload.title || 'Bài tập');
        const status = payload.status === 'approved' ? 'ĐƯỢC CHẤP THUẬN' : 'BỊ TỪ CHỐI';
        const note = payload.reviewNote ? `Nhận xét: ${String(payload.reviewNote)}` : '';
        const subject = sanitizeHeaderText(
          `[IELTS LMS] Kết quả yêu cầu gia hạn bài tập: ${title}`,
        );
        const html = `
          <h2>Kết quả xét duyệt gia hạn</h2>
          <p>Chào bạn,</p>
          <p>Yêu cầu xin gia hạn bài tập <strong>${escapeHtml(title)}</strong> của bạn đã <strong>${escapeHtml(status)}</strong>.</p>
          ${note ? `<p><strong>${escapeHtml(note)}</strong></p>` : ''}
          <p>Vui lòng kiểm tra lại hạn nộp mới trên hệ thống.</p>
        `;
        const text = `Yêu cầu xin gia hạn bài tập ${title} đã ${status}. ${note}`;
        return { subject, html, text };
      }

      case 'password-reset': {
        const fullName = String(payload.fullName || 'bạn');
        const resetToken = String(payload.resetToken || '');
        const safeResetUrl = sanitizeHttpUrl(payload.resetUrl);
        const escapedResetUrl = safeResetUrl ? escapeHtml(safeResetUrl) : '';
        const expiresInMinutes = Number(payload.expiresInMinutes ?? 15);
        const safeExpires = Number.isFinite(expiresInMinutes) ? expiresInMinutes : 15;
        const subject = '[IELTS LMS] Yêu cầu đặt lại mật khẩu';
        const resetLinkHtml = escapedResetUrl
          ? `<p>Bạn có thể đặt lại mật khẩu qua liên kết sau: <a href="${escapedResetUrl}">${escapedResetUrl}</a></p>`
          : '';
        const resetLinkText = safeResetUrl ? ` Liên kết đặt lại mật khẩu: ${safeResetUrl}.` : '';
        const html = `
          <h2>Yêu cầu đặt lại mật khẩu</h2>
          <p>Chào <strong>${escapeHtml(fullName)}</strong>,</p>
          <p>Chúng tôi đã nhận được yêu cầu đặt lại mật khẩu cho tài khoản IELTS LMS của bạn.</p>
          ${resetLinkHtml}
          <p>Mã đặt lại mật khẩu của bạn: <strong>${escapeHtml(resetToken)}</strong></p>
          <p>Mã có hiệu lực trong <strong>${escapeHtml(safeExpires)} phút</strong>. Nếu bạn không thực hiện yêu cầu này, vui lòng bỏ qua email.</p>
        `;
        const text = `Chào ${fullName}, mã đặt lại mật khẩu IELTS LMS của bạn là: ${resetToken}.${resetLinkText} Mã có hiệu lực trong ${safeExpires} phút.`;
        return { subject, html, text };
      }

      case 'assignment-schedule-reminder': {
        const courseTitle = String(payload.courseTitle || 'Khóa học');
        const courseCode = String(payload.courseCode || '');
        const isoWeek = String(payload.isoWeek || '');
        const windowStartVn = String(payload.windowStartVn || '');
        const windowEndVn = String(payload.windowEndVn || '');
        const courseLabel = courseCode ? `${courseCode} (${courseTitle})` : courseTitle;
        const weekLabel = isoWeek ? ` (${isoWeek})` : '';
        const windowRange =
          windowStartVn && windowEndVn ? `${windowStartVn} – ${windowEndVn}` : '7 ngày tới';

        const subject = sanitizeHeaderText(
          `[IELTS LMS] Nhắc lên lịch giao bài tuần tới${weekLabel}: ${courseLabel}`,
        );
        const html = `
          <h2>Nhắc lên lịch giao bài tập tuần tới</h2>
          <p>Chào thầy/cô,</p>
          <p>Khóa học <strong>${escapeHtml(courseLabel)}</strong> chưa có bài tập nào được lên lịch trong 7 ngày tới (${escapeHtml(windowRange)})${escapeHtml(weekLabel)}.</p>
          <p>Vui lòng truy cập hệ thống để lên lịch giao bài trước 1 tuần.</p>
        `;
        const text = `Nhắc lên lịch giao bài tuần tới${weekLabel}: Khóa học ${courseLabel} chưa có bài tập nào được lên lịch trong 7 ngày tới (${windowRange}). Vui lòng lên lịch giao bài trước 1 tuần.`;
        return { subject, html, text };
      }

      default: {
        const subject = sanitizeHeaderText(
          payload.subject || `[IELTS LMS] Thông báo hệ thống`,
        );
        const html = payload.body
          ? `<p>${escapeHtml(payload.body)}</p>`
          : `<p>Thông báo từ IELTS LMS</p>`;
        const text = String(payload.body || 'Thông báo từ IELTS LMS');
        return { subject, html, text };
      }
    }
  }

  /**
   * Dispatch email via Nodemailer or structured log in mock mode
   */
  async sendMail(options: SendMailOptions): Promise<{ messageId: string }> {
    const from = `"${this.fromName}" <${this.fromAddress}>`;

    if (this.isMockMode || !this.transporter) {
      const mockId = `mock-email-${Date.now()}-${Math.random().toString(36).slice(2, 8)}`;
      this.logger.log(`[MOCK EMAIL DISPATCH] To: ${options.to} | Subject: ${options.subject} | ID: ${mockId}`);
      return { messageId: mockId };
    }

    try {
      const info = await this.transporter.sendMail({
        from,
        to: options.to,
        subject: options.subject,
        html: options.html,
        text: options.text,
        attachments: options.html.includes(`src="cid:${LOGO_CID}"`)
          ? [{
              filename: 'rise-logo.png',
              path: join(__dirname, 'rise-logo.png'),
              cid: LOGO_CID,
              contentDisposition: 'inline',
            }]
          : undefined,
      });

      return { messageId: info.messageId };
    } catch (err: any) {
      this.logger.error(`Failed to send email to ${options.to}: ${err.message}`);
      throw err;
    }
  }
}

