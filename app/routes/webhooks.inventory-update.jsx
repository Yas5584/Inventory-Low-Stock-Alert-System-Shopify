import { authenticate } from "../shopify.server";
import { sendLowStockEmail } from "../email.server";

export const action = async ({ request }) => {
  const { topic, shop, session, admin, payload } = await authenticate.webhook(request);

  console.log(`[Webhook DEBUG] Received ${topic} for ${shop}`);
  console.log(`[Webhook DEBUG] Payload available: ${payload.available}, Item ID: ${payload.inventory_item_id}`);

  if (!admin) {
    console.log("[Webhook DEBUG] No admin access. Exiting.");
    return new Response();
  }

  try {
    // 1. Fetch Settings
    const shopData = await admin.graphql(
      `query getSettings {
         shop {
           metafield(namespace: "inventory_alert_app", key: "settings") {
             value
           }
         }
       }`
    );

    const shopJson = await shopData.json();
    const settingsJson = shopJson.data?.shop?.metafield?.value;

    if (!settingsJson) {
      console.log("No settings found for shop", shop);
      return new Response();
    }

    const settings = JSON.parse(settingsJson);
    console.log(`[Webhook DEBUG] Settings: emailEnabled=${settings.emailEnabled}, threshold=${settings.threshold}, alertEmail=${settings.alertEmail}`);

    // If alerts are disabled or no email set, exit
    if (!settings.emailEnabled || !settings.alertEmail) {
      console.log("[Webhook DEBUG] Alerts disabled or email missing. Exiting.");
      return new Response();
    }

    const THRESHOLD = settings.threshold || 10;
    const inventoryItemId = payload.inventory_item_id;
    const available = payload.available;

    // Check if stock is below threshold
    if (available < THRESHOLD) {
      // 2. We need Product and Variant Title. 
      // Payload gives inventory_item_id. We can find the variant associated with it.
      // We will search variants by inventory_item_id
      const variantResponse = await admin.graphql(
        `query getVariant($inventoryItemId: ID!) {
          productVariants(first: 1, query: $inventoryItemId) {
            edges {
              node {
                displayName
                product {
                  title
                }
                title
              }
            }
          }
        }`,
        {
          variables: {
            inventoryItemId: `gid://shopify/InventoryItem/${inventoryItemId}`,
          },
        }
      );

      const variantJson = await variantResponse.json();
      const variantNode = variantJson.data?.productVariants?.edges?.[0]?.node;

      if (variantNode) {
        const productTitle = variantNode.product.title;
        const variantTitle = variantNode.title;

        console.log(`Sending alert for ${productTitle} - ${variantTitle}`);

        await sendLowStockEmail({
          productTitle,
          variantTitle,
          quantity: available,
          recipient: settings.alertEmail
        });
      }
    }

  } catch (error) {
    console.error("Error processing inventory webhook:", error);
  }

  return new Response();
};
