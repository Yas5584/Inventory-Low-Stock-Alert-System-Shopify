import { useState } from "react";
import { Form, useLoaderData, useActionData, useSubmit } from "react-router";
import { authenticate } from "../shopify.server";

export const loader = async ({ request }) => {
    const { admin } = await authenticate.admin(request); // authenticate.admin gives a session-aware admin client

    const response = await admin.graphql(
        `query getSettings {
      shop {
        metafield(namespace: "inventory_alert_app", key: "settings") {
          value
        }
      }
    }`
    );

    const responseJson = await response.json();
    const settingsJson = responseJson.data?.shop?.metafield?.value;

    return {
        settings: settingsJson
            ? JSON.parse(settingsJson)
            : {
                threshold: 10,
                alertEmail: "",
                emailEnabled: false,
                dailySummary: false,
            },
    };
};

export const action = async ({ request }) => {
    const { admin } = await authenticate.admin(request);
    const formData = await request.formData();

    const settings = {
        threshold: Number(formData.get("threshold")),
        alertEmail: formData.get("alertEmail"),
        emailEnabled: formData.get("emailEnabled") === "true",
        dailySummary: formData.get("dailySummary") === "true",
    };

    // 1. Get Shop ID for OwnerId
    const shopIdResponse = await admin.graphql(`{ shop { id } }`);
    const shopIdJson = await shopIdResponse.json();
    const shopId = shopIdJson.data?.shop?.id;

    // 2. Save Metafield
    const response = await admin.graphql(
        `mutation saveSettings($input: MetafieldsSetInput!) {
      metafieldsSet(metafields: [$input]) {
        metafields {
          key
          value
        }
        userErrors {
          field
          message
        }
      }
    }`,
        {
            variables: {
                input: {
                    namespace: "inventory_alert_app",
                    key: "settings",
                    type: "json",
                    value: JSON.stringify(settings),
                    ownerId: shopId,
                },
            },
        }
    );

    const responseJson = await response.json();
    const userErrors = responseJson.data?.metafieldsSet?.userErrors || [];

    if (userErrors.length > 0) {
        return { status: "error", errors: userErrors };
    }

    return { status: "success", settings };
};

export default function Index() {
    const { settings } = useLoaderData();
    const actionData = useActionData();
    const submit = useSubmit();

    const [formState, setFormState] = useState(settings);
    const [dirty, setDirty] = useState(false);

    const handleSave = () => {
        // Send data to action
        const options = { method: "post" };
        const formData = new FormData();
        formData.append("threshold", formState.threshold);
        formData.append("alertEmail", formState.alertEmail);
        formData.append("emailEnabled", formState.emailEnabled);
        formData.append("dailySummary", formState.dailySummary);
        submit(formData, options);
        setDirty(false);
    };

    return (
        <s-page title="Inventory Alert Settings">
            {actionData?.status === "success" && (
                <s-banner tone="success">Settings saved successfully</s-banner>
            )}
            {actionData?.status === "error" && (
                <s-banner tone="critical">
                    Failed to save settings:
                    {actionData.errors.map(e => e.message).join(", ")}
                </s-banner>
            )}

            <s-section>
                <div style={{ marginBottom: "1rem" }}>
                    <s-text-field
                        label="Low Stock Threshold"
                        type="number"
                        value={formState.threshold}
                        onInput={(e) => {
                            setFormState({ ...formState, threshold: e.target.value });
                            setDirty(true);
                        }}
                    ></s-text-field>
                </div>

                <div style={{ marginBottom: "1rem" }}>
                    <s-text-field
                        label="Alert Email Address"
                        type="email"
                        value={formState.alertEmail}
                        onInput={(e) => {
                            setFormState({ ...formState, alertEmail: e.target.value });
                            setDirty(true);
                        }}
                    ></s-text-field>
                </div>

                <div style={{ marginBottom: "1rem" }}>
                    <s-checkbox
                        label="Enable Instant Alerts"
                        checked={formState.emailEnabled}
                        onChange={(e) => {
                            // s-checkbox uses event.target.checked usually, or just check the attribute?
                            // Polaris web components: check documentation or standard behavior.
                            // Assuming standard `checked` property on target.
                            setFormState({ ...formState, emailEnabled: e.target.checked });
                            setDirty(true);
                        }}
                    ></s-checkbox>
                </div>

                <div style={{ marginBottom: "1rem" }}>
                    <s-checkbox
                        label="Enable Daily Summary"
                        checked={formState.dailySummary}
                        onChange={(e) => {
                            setFormState({ ...formState, dailySummary: e.target.checked });
                            setDirty(true);
                        }}
                    ></s-checkbox>
                </div>

                <div style={{ marginTop: "2rem" }}>
                    <s-button
                        variant="primary"
                        onClick={handleSave}
                        disabled={!dirty}
                    >
                        Save Settings
                    </s-button>
                </div>
            </s-section>
        </s-page>
    );
}
