import { element } from "./dom.ts";

export type GentleChoice = {
  id: string;
  label: string;
  primary?: boolean;
  disabled?: boolean;
};

export function askGentle(
  title: string,
  message: string,
  choices: GentleChoice[],
): Promise<string> {
  return new Promise((resolve) => {
    document.querySelector(".gentle-card")?.remove();
    const previousFocus =
      document.activeElement instanceof HTMLElement
        ? document.activeElement
        : undefined;
    const card = element("div", "gentle-card");
    card.setAttribute("role", "alertdialog");
    card.setAttribute("aria-modal", "true");
    card.setAttribute("aria-label", title);
    const head = element("div", "gentle-card-head");
    const icon = element("span", "gentle-card-icon", "!");
    const text = element("div", "gentle-card-text");
    text.append(
      element("div", "gentle-card-title", title),
      element("div", "gentle-card-message", message),
    );
    const dismiss = element("button", "gentle-card-dismiss", "\u00d7");
    dismiss.setAttribute("aria-label", "Dismiss");
    head.append(icon, text, dismiss);
    const actions = element("div", "gentle-card-actions");
    const settle = (id: string) => {
      card.remove();
      if (previousFocus?.isConnected) previousFocus.focus();
      resolve(id);
    };
    dismiss.onclick = () => settle("dismiss");
    for (const choice of choices) {
      const button = element(
        "button",
        choice.primary ? "button primary small" : "button secondary small",
        choice.label,
      );
      button.disabled = choice.disabled === true;
      button.setAttribute("aria-disabled", String(button.disabled));
      button.onclick = () => settle(choice.id);
      actions.append(button);
    }
    card.append(head, actions);
    document.body.append(card);
    actions
      .querySelector<HTMLButtonElement>("button:not(:disabled)")
      ?.focus();
    card.addEventListener("keydown", (event) => {
      if (event.key === "Escape") {
        event.preventDefault();
        settle("dismiss");
      }
    });
  });
}

export function askGentleInput(
  title: string,
  initial: string,
): Promise<string | null> {
  return new Promise((resolve) => {
    document.querySelector(".gentle-card")?.remove();
    const card = element("div", "gentle-card");
    card.setAttribute("role", "alertdialog");
    card.setAttribute("aria-label", title);
    const head = element("div", "gentle-card-head");
    const text = element("div", "gentle-card-text");
    text.append(element("div", "gentle-card-title", title));
    const dismiss = element("button", "gentle-card-dismiss", "\u00d7");
    dismiss.setAttribute("aria-label", "Dismiss");
    head.append(text, dismiss);
    const input = element("input", "gentle-card-input");
    input.id = "gentle-card-input";
    input.name = "gentle-card-input";
    input.autocomplete = "off";
    input.setAttribute("aria-label", title);
    input.value = initial;
    const actions = element("div", "gentle-card-actions");
    const settle = (value: string | null) => {
      card.remove();
      resolve(value);
    };
    dismiss.onclick = () => settle(null);
    const cancel = element("button", "button secondary small", "Cancel");
    cancel.onclick = () => settle(null);
    const ok = element("button", "button primary small", "OK");
    ok.onclick = () => settle(input.value);
    input.onkeydown = (event) => {
      if (event.key === "Enter") settle(input.value);
      else if (event.key === "Escape") settle(null);
    };
    actions.append(cancel, ok);
    card.append(head, input, actions);
    document.body.append(card);
    input.focus();
    input.select();
  });
}

export function noticeGentle(message: string) {
  void askGentle("Continue", message, [
    { id: "ok", label: "OK", primary: true },
  ]);
}
