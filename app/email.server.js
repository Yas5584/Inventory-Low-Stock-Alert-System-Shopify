import nodemailer from "nodemailer";

export const sendLowStockEmail = async ({
  productTitle,
  variantTitle,
  quantity,
  recipient,
  isDailySummary,
  items,
  shop
}) => {
  if (!recipient) {
    console.log("No recipient email configured.");
    return;
  }

  const host = process.env.SMTP_HOST;
  const port = process.env.SMTP_PORT;
  const user = process.env.SMTP_USER;
  const pass = process.env.SMTP_PASS;

  // Fallback to console log if SMTP is not configured
  if (!host || !user || !pass) {
    console.log("==========================================");
    console.log(isDailySummary ? "   [DAILY SUMMARY SIMULATION]   " : "   [LOW STOCK ALERT SIMULATION]   ");
    console.log("==========================================");
    console.log(`To: ${recipient}`);
    if (isDailySummary && items) {
      console.log(`Shop: ${shop}`);
      console.log(`Low Stock Items (${items.length}):`);
      items.forEach(item => {
        console.log(`- ${item.productRaw} (${item.variantRaw}): ${item.inventoryQuantity}`);
      });
    } else {
      console.log(`Product: ${productTitle}`);
      console.log(`Variant: ${variantTitle}`);
      console.log(`Quantity: ${quantity}`);
    }
    console.log("==========================================");
    return;
  }

  const transporter = nodemailer.createTransport({
    host,
    port: port || 587,
    secure: false,
    auth: {
      user,
      pass,
    },
  });

  try {
    let subject, text, html;

    if (isDailySummary && items) {
      subject = `Daily Low Stock Summary - ${shop}`;
      text = `Daily Summary for ${shop}\n\nThe following items are low on stock:\n\n` +
        items.map(i => `- ${i.productRaw} (${i.variantRaw}): ${i.inventoryQuantity}`).join('\n');

      const listItems = items.map(i => `<li><strong>${i.productRaw}</strong> (${i.variantRaw}): <span style="color:red">${i.inventoryQuantity}</span></li>`).join('');
      html = `
            <h2>Daily Low Stock Summary</h2>
            <p>The following items are below the threshold:</p>
            <ul>${listItems}</ul>
        `;
    } else {
      subject = `Low Stock Alert: ${productTitle}`;
      text = `The product "${productTitle}" (${variantTitle}) is low on stock.\nCurrent Quantity: ${quantity}`;
      html = `
            <h2>Low Stock Alert</h2>
            <p>The product <strong>${productTitle}</strong> (${variantTitle}) is low on stock.</p>
            <p>Current Quantity: <strong>${quantity}</strong></p>
        `;
    }

    const info = await transporter.sendMail({
      from: '"Inventory Alert" <no-reply@example.com>',
      to: recipient,
      subject,
      text,
      html,
    });

    console.log("Email sent: %s", info.messageId);
  } catch (error) {
    console.error("Error sending email:", error);
  }
};
