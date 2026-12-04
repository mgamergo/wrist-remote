AppSettingsPage({
  build(props) {
    const endpoint = props.settingsStorage.getItem("endpoint") || "";
    const token = props.settingsStorage.getItem("token") || "";

    return Section({}, [
      Section({}, [
        TextInput({
          label: "Helper endpoint (https://…ts.net)",
          value: endpoint,
          placeholder: "https://laptop.tailnet-name.ts.net",
          onChange: (value) => {
            props.settingsStorage.setItem("endpoint", String(value || "").trim());
          },
        }),
      ]),
      Section({}, [
        TextInput({
          label: "Token",
          value: token,
          type: "password",
          onChange: (value) => {
            const next = String(value || "").trim();
            if (next.length === 0 || next.length >= 32) {
              props.settingsStorage.setItem("token", next);
            }
          },
        }),
      ]),
      Section({}, [
        Text({
          text: "Use the https helper URL on your Tailscale tailnet. Tokens shorter than 32 characters are rejected. The token stays in phone storage and is never sent to the watch.",
        }),
      ]),
    ]);
  },
});
