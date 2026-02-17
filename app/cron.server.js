import prisma from "./db.server";
import { sendLowStockEmail } from "./email.server";

let shopifyClient;

export const startCron = (shopify) => {
    shopifyClient = shopify;
    console.log("Cron job initialized. Scheduled for every 1 minute (DEBUG MODE).");
    // DEBUG: Inspect shopify object
    if (shopify) {
        console.log("DEBUG: shopify object keys:", Object.keys(shopify));
        if (shopify.api) {
            console.log("DEBUG: shopify.api exists");
        } else {
            console.log("DEBUG: shopify.api is MISSING");
        }
    } else {
        console.log("DEBUG: shopify object is undefined/null in startCron");
    }

    // Schedule to run every 1 minute for debugging
    setInterval(runDailyInventoryCheck, 60 * 1000);

    // Also run immediately on startup
    runDailyInventoryCheck();
};

const runDailyInventoryCheck = async () => {
    console.log("--------------------------------------------------");
    console.log("Running daily inventory check (DEBUG)...");
    console.log("--------------------------------------------------");

    try {
        // 1. Find all offline sessions (shops)
        const sessions = await prisma.session.findMany({
            where: { isOnline: false },
        });

        for (const session of sessions) {
            console.log(`Processing session for shop: ${session.shop}`);
            await processShopSession(session);
        }
    } catch (error) {
        console.error("Cron job error:", error);
    }
};

const processShopSession = async (session) => {
    const { shop, accessToken } = session;

    // Helper for GraphQL requests using fetch to bypass potential library issues
    const graphqlRequest = async (query) => {
        try {
            // Try using unauthenticated.admin first
            if (shopifyClient) {
                const { admin } = await shopifyClient.unauthenticated.admin(shop);
                const response = await admin.graphql(query);
                return await response.json();
            }
        } catch (err) {
            console.log(`[Fallback] unauthenticated.admin failed for ${shop}: ${err.message}. Using fetch.`);
        }

        // Fallback to direct fetch
        const response = await fetch(`https://${shop}/admin/api/2025-01/graphql.json`, {
            method: 'POST',
            headers: {
                'Content-Type': 'application/json',
                'X-Shopify-Access-Token': accessToken,
            },
            body: JSON.stringify({ query }),
        });

        if (!response.ok) {
            throw new Error(`GraphQL fetch failed: ${response.status} ${response.statusText}`);
        }
        return await response.json();
    };

    try {
        console.log(`Processing session for shop: ${shop}`);

        // 1. Get Settings
        const settingsData = await graphqlRequest(
            `query getSettings {
                shop {
                    metafield(namespace: "inventory_alert_app", key: "settings") {
                        value
                    }
                }
            }`
        );

        const settingsJson = settingsData.data?.shop?.metafield?.value;
        if (!settingsJson) {
            console.log(`No settings found for ${shop}`);
            return;
        }

        const settings = JSON.parse(settingsJson);
        console.log(`Settings for ${shop}:`, settings);

        // Only proceed if daily summary is enabled
        if (!settings.dailySummary || !settings.alertEmail) {
            console.log(`Skipping ${shop}: dailySummary=${settings.dailySummary}, alertEmail=${settings.alertEmail}`);
            return;
        }

        const THRESHOLD = settings.threshold || 10;

        // 2. Query Products (simplified to first 50)
        const productsData = await graphqlRequest(
            `query getProducts {
                products(first: 50) {
                    edges {
                        node {
                            title
                            variants(first: 10) {
                                edges {
                                    node {
                                        title
                                        inventoryQuantity
                                        displayName
                                    }
                                }
                            }
                        }
                    }
                }
            }`
        );

        const products = productsData.data?.products?.edges || [];
        const lowStockItems = [];

        for (const pEdge of products) {
            const product = pEdge.node;
            const variants = product.variants?.edges || [];
            for (const vEdge of variants) {
                const variant = vEdge.node;
                if (variant.inventoryQuantity < THRESHOLD) {
                    lowStockItems.push({
                        productRaw: product.title,
                        variantRaw: variant.title,
                        displayName: variant.displayName,
                        inventoryQuantity: variant.inventoryQuantity
                    });
                }
            }
        }

        console.log(`Found ${lowStockItems.length} low stock items for ${shop}`);

        if (lowStockItems.length > 0) {
            console.log(`Found ${lowStockItems.length} low stock items for ${shop}. Sending summary.`);

            await sendLowStockEmail({
                recipient: settings.alertEmail,
                isDailySummary: true,
                items: lowStockItems,
                shop: shop
            });
        }

    } catch (error) {
        console.error(`Error processing shop ${shop}:`, error);
    }
};
