import { Resend } from 'resend';
import { EmailNotification, StoreSettings } from '@/models/SupportingModels';
import { IOrder } from '@/models/Order';

function getResend() {
  return new Resend(process.env.RESEND_API_KEY!);
}

export function buildBrandedHtml(brandName: string, title: string, bodyHtml: string) {
  return `
  <div style="font-family:Inter,Arial,sans-serif;max-width:600px;margin:0 auto;border:1px solid #e5e7eb;border-radius:10px;overflow:hidden;">
    <div style="background:#0f172a;color:#ffffff;padding:20px 24px;">
      <h1 style="margin:0;font-size:20px;letter-spacing:0.4px;">${brandName}</h1>
    </div>
    <div style="padding:24px;color:#1e293b;line-height:1.6;font-size:15px;">
      <h2 style="margin-top:0;font-size:18px;color:#0f172a;">${title}</h2>
      ${bodyHtml}
    </div>
    <div style="background:#f8fafc;padding:16px 24px;font-size:12px;color:#64748b;text-align:center;">
      © ${new Date().getFullYear()} ${brandName}. All rights reserved.
    </div>
  </div>`;
}

export async function sendTransactionalEmail(params: {
  to: string;
  subject: string;
  type: string;
  html: string;
  orderId?: string;
}) {
  const from = process.env.EMAIL_FROM || 'VivanX <orders@vivanx.in>';
  try {
    const resend = getResend();
    const { data, error } = await resend.emails.send({
      from,
      to: params.to,
      subject: params.subject,
      html: params.html,
    });
    if (error) throw new Error(error.message);

    await EmailNotification.create({
      to: params.to,
      subject: params.subject,
      type: params.type,
      orderId: params.orderId,
      providerMessageId: data?.id,
      status: 'sent',
    });
  } catch (err: any) {
    await EmailNotification.create({
      to: params.to,
      subject: params.subject,
      type: params.type,
      orderId: params.orderId,
      status: 'failed',
      error: err.message,
    });
  }
}

export async function sendOrderEmails(
  order: IOrder,
  type: 'PAYMENT_CONFIRMED' | 'COD_CONFIRMED' | 'SHIPPED' | 'DELIVERED' | 'CANCELLED',
  extra?: { awbNumber?: string; trackingUrl?: string }
) {
  const settings = await StoreSettings.findOne({ singletonKey: 'GLOBAL' });
  const brand = settings?.brandName || 'VivanX';
  const adminEmail = settings?.emailNotifications?.adminOrderAlertEmail || process.env.ADMIN_NOTIFICATION_EMAIL;
  const appUrl = process.env.NEXT_PUBLIC_APP_URL || 'https://vivanx.in';

  const itemsHtml = order.items
    .map((i) => `<li>${i.name} × ${i.quantity} — ₹${i.lineTotal}</li>`)
    .join('');

  const subjectMap = {
    PAYMENT_CONFIRMED: `Payment & Order Confirmed (${order.orderNumber}) — ${brand}`,
    COD_CONFIRMED: `COD Order Confirmed (${order.orderNumber}) — ${brand}`,
    SHIPPED: `Order Dispatched (${order.orderNumber}) — AWB ${extra?.awbNumber || ''}`,
    DELIVERED: `Order Delivered (${order.orderNumber}) — ${brand}`,
    CANCELLED: `Order Cancelled (${order.orderNumber}) — ${brand}`,
  };

  const trackingHtml = extra?.awbNumber
    ? `<p><strong>Courier:</strong> Delhivery | <strong>AWB / Tracking No:</strong> ${extra.awbNumber}</p>
       <p><a href="${extra.trackingUrl || `${appUrl}/track-order`}">Track Live Shipment</a></p>`
    : `<p>Track status anytime at <a href="${appUrl}/track-order">${appUrl}/track-order</a></p>`;

  await sendTransactionalEmail({
    to: order.customer.email,
    subject: subjectMap[type],
    type,
    orderId: order._id.toString(),
    html: buildBrandedHtml(
      brand,
      `Hi ${order.customer.name}, update on Order ${order.orderNumber}`,
      `<p><strong>Status:</strong> ${order.orderStatus} | <strong>Total:</strong> ₹${order.pricing.totalAmount} (${order.paymentMethod})</p>
       ${trackingHtml}
       <ul>${itemsHtml}</ul>`
    ),
  });

  if (adminEmail && (type === 'PAYMENT_CONFIRMED' || type === 'COD_CONFIRMED')) {
    await sendTransactionalEmail({
      to: adminEmail,
      subject: `[New Order] ${order.orderNumber} — ₹${order.pricing.totalAmount} (${order.paymentMethod})`,
      type: 'ADMIN_NEW_ORDER',
      orderId: order._id.toString(),
      html: buildBrandedHtml(
        brand,
        `New Order Received: ${order.orderNumber}`,
        `<p>Customer: ${order.customer.name} (${order.customer.phone})</p>
         <p>Address: ${order.shippingAddress.addressLine1}, ${order.shippingAddress.city}, ${order.shippingAddress.state} - ${order.shippingAddress.pincode}</p>
         <ul>${itemsHtml}</ul>
         <p><a href="${appUrl}/admin/orders/${order._id}">Manage Order in Admin</a></p>`
      ),
    });
  }
      }
