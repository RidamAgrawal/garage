import Phaser from "phaser";
import { UIComponent } from "@/ui/core/UIComponent";
import { UITheme } from "@/ui/core/UITheme";

export type TextInputType = "text" | "email" | "password" | "otp";

type Slot = Phaser.GameObjects.GameObject & {
  displayWidth: number;
  setPosition(x: number, y: number): unknown;
};

export interface TextInputProps {
  width: number;
  height: number;
  type?: TextInputType;
  value?: string;
  placeholder?: string;
  label?: string;
  maxLength?: number;
  disabled?: boolean;
  error?: boolean;
  validationMessage?: string;
  fontSize?: number;
  padding?: number;
  autocomplete?: AutoFill;
  showPasswordToggle?: boolean;
  /** Center-origin children owned by this field, like the slots on Button. */
  prefix?: Slot;
  suffix?: Slot;
}

export interface TextInputEvents {
  change: (value: string) => void;
  focus: () => void;
  blur: () => void;
  submit: () => void;
  cancel: () => void;
}

export class TextInput<
  P extends TextInputProps = TextInputProps,
> extends UIComponent<P, TextInputEvents> {
  private readonly background: Phaser.GameObjects.Graphics;
  private readonly valueText: Phaser.GameObjects.Text;
  private readonly labelText: Phaser.GameObjects.Text;
  private readonly feedback: Phaser.GameObjects.Text;
  private readonly caret: Phaser.GameObjects.Rectangle;
  private readonly selection: Phaser.GameObjects.Rectangle;
  private readonly nativeInput: HTMLInputElement;
  private readonly nativeEvents = new AbortController();
  private readonly slots: Partial<Record<"prefix" | "suffix", Slot>> = {};
  private blink?: Phaser.Time.TimerEvent;
  private focused = false;
  private passwordVisible = false;
  private scrollOffset = 0;

  constructor(scene: Phaser.Scene, x: number, y: number, props: NoInfer<P>) {
    super(scene, x, y, { ...props });
    this.background = scene.add.graphics();
    const style = {
      fontFamily: UITheme.fonts.body,
      fontSize: 16,
      fontStyle: "bold",
    };
    this.labelText = scene.add
      .text(0, 0, "", { ...style, color: "#fff2cb" })
      .setOrigin(0, 1);
    this.feedback = scene.add
      .text(0, 0, "", { ...style, color: "#ffafa1" })
      .setOrigin(0, 0);
    this.selection = scene.add
      .rectangle(0, 0, 1, 1, 0x318edb, 0.45)
      .setOrigin(0, 0.5);
    this.valueText = scene.add
      .text(0, 0, "", { fontFamily: UITheme.fonts.body })
      .setOrigin(0, 0.5);
    this.caret = scene.add.rectangle(0, 0, 2, 1, UITheme.colors.ink);
    this.add([
      this.background,
      this.labelText,
      this.feedback,
      this.selection,
      this.valueText,
      this.caret,
    ]);

    this.nativeInput = this.createNativeInput();
    this.setSize(props.width, props.height);
    this.setInteractive();
    this.on("pointerdown", this.onFieldDown, this);
    scene.input.on("pointerdown", this.onSceneDown);
    this.layout();
  }

  public get value(): string {
    return this.nativeInput.value;
  }

  public setValue(value: string): void {
    const previous = this.value;
    this.nativeInput.value = this.normalize(value);
    this.syncValue();
    if (previous !== this.value) this.emit("change", this.value);
  }

  public clear(): void {
    this.passwordVisible = false;
    this.setValue("");
    this.drawBackground();
  }

  public focus(): void {
    if (!this.props.disabled) this.nativeInput.focus({ preventScroll: true });
  }

  public blur(): void {
    this.nativeInput.blur();
  }

  public togglePasswordVisibility(): void {
    if (this.props.type !== "password" || this.props.disabled) return;
    this.passwordVisible = !this.passwordVisible;
    this.drawBackground();
    this.renderValue();
  }

  protected get appearance(): "plain" | "light" | "dark" {
    return "plain";
  }

  protected get contentY(): number {
    return 0;
  }

  protected override onRender(changed: Partial<P>): void {
    if (
      "type" in changed ||
      this.props.disabled ||
      "showPasswordToggle" in changed ||
      "suffix" in changed
    )
      this.passwordVisible = false;
    this.layout();
  }

  private get showEye(): boolean {
    return (
      this.props.type === "password" &&
      this.props.showPasswordToggle !== false &&
      !this.props.suffix
    );
  }

  private get padding(): number {
    return this.props.padding ?? (this.appearance === "plain" ? 16 : 24);
  }

  private layout(): void {
    const p = this.props;
    const { width, height, type } = p;
    const fontSize = p.fontSize ?? 22;
    const left = -width / 2;
    const input = this.nativeInput;
    this.setSize(width, height);
    this.input!.hitArea.setSize(width, height);
    this.input!.enabled = !p.disabled;
    input.disabled = !!p.disabled;
    input.type = type === "password" ? "password" : "text";
    input.inputMode =
      type === "email" ? "email" : type === "otp" ? "numeric" : "text";
    input.autocomplete =
      p.autocomplete ??
      (type === "otp"
        ? "one-time-code"
        : type === "password"
          ? "current-password"
          : type === "email"
            ? "email"
            : "off");
    input.setAttribute("aria-label", p.label || p.placeholder || "Input");
    input.setAttribute(
      "aria-invalid",
      String(!!(p.error || p.validationMessage)),
    );
    input.setAttribute("aria-description", p.validationMessage ?? "");
    // Filter a formatted OTP paste before limiting its digits.
    if (p.maxLength !== undefined && type !== "otp")
      input.maxLength = Math.max(0, p.maxLength);
    else input.removeAttribute("maxlength");
    this.labelText
      .setText(p.label ?? "")
      .setPosition(left + 4, -height / 2 - 6);
    this.feedback
      .setText(p.validationMessage ?? "")
      .setPosition(left + 4, height / 2 + 6)
      .setWordWrapWidth(width - 8);
    for (const key of ["prefix", "suffix"] as const) {
      const old = this.slots[key];
      const slot = p[key];
      if (old !== slot) {
        if (old) this.remove(old, true);
        if (slot) this.add(slot);
        this.slots[key] = slot;
      }
      if (slot)
        slot.setPosition(
          (key === "prefix" ? -1 : 1) *
            (width / 2 - this.padding - slot.displayWidth / 2),
          this.contentY,
        );
    }
    const start = this.padding + (p.prefix ? p.prefix.displayWidth + 8 : 0);
    const end =
      this.padding +
      (p.suffix ? p.suffix.displayWidth + 8 : this.showEye ? 36 : 0);
    const dark = this.appearance === "dark";
    this.valueText
      .setPosition(left + start, this.contentY)
      .setFontSize(fontSize)
      .setShadow(0, dark ? 2 : 0, "#302319", 0, false, dark)
      .setFixedSize(Math.max(1, width - start - end), 0);
    this.caret
      .setSize(2, fontSize)
      .setFillStyle(
        this.appearance === "dark" ? UITheme.colors.white : UITheme.colors.ink,
      );
    this.setAlpha(p.disabled ? 0.55 : 1);
    const value = this.normalize(p.value ?? "");
    if (input.value !== value) input.value = value;
    this.syncValue();
    this.drawBackground();
  }

  private drawBackground(): void {
    const { width, height, error, validationMessage } = this.props;
    const colors = UITheme.colors;
    const invalid = error || validationMessage;
    const g = this.background.clear();
    const plain = this.appearance === "plain";
    if (plain)
      g.fillStyle(colors.parchment).fillRoundedRect(
        -width / 2,
        -height / 2,
        width,
        height,
        6,
      );
    if (plain || invalid || this.focused) {
      const border = invalid
        ? colors.health
        : this.focused
          ? colors.gold
          : colors.wood;
      const pad = plain ? 0 : 2;
      g.lineStyle(3, border).strokeRoundedRect(
        -width / 2 - pad,
        -height / 2 - pad,
        width + 2 * pad,
        height + 2 * pad,
        plain ? 6 : 12,
      );
    }
    if (this.showEye) {
      const x = width / 2 - this.padding - 12;
      const color = this.appearance === "dark" ? colors.white : colors.ink;
      const y = this.contentY;
      g.lineStyle(2.5, color).strokeEllipse(x, y, 23, 14);
      g.fillStyle(color).fillCircle(x, y, 4);
      if (!this.passwordVisible) g.lineBetween(x - 11, y - 10, x + 11, y + 10);
    }
  }

  private createNativeInput(): HTMLInputElement {
    const input = document.createElement("input");
    input.autocapitalize = "none";
    input.spellcheck = false;
    Object.assign(input.style, {
      position: "fixed",
      // A collapsed input makes mobile Chrome insert every character at index 0.
      width: "100%",
      height: "1px",
      left: "0",
      top: "0",
      opacity: "0",
      pointerEvents: "none",
      fontSize: "16px",
    });
    const attach = () =>
      (this.scene.game.canvas.parentElement ?? document.body).appendChild(
        input,
      );
    attach();
    const options = { signal: this.nativeEvents.signal };
    document.addEventListener("fullscreenchange", attach, options);
    input.addEventListener("focus", this.onFocus, options);
    input.addEventListener("blur", this.onBlur, options);
    input.addEventListener("input", this.onInput, options);
    input.addEventListener("compositionend", this.onInput, options);
    input.addEventListener("keydown", this.onKey, options);
    input.addEventListener("keyup", this.updateSelection, options);
    input.addEventListener("select", this.updateSelection, options);
    document.addEventListener(
      "selectionchange",
      this.onSelectionChange,
      options,
    );
    return input;
  }

  private onFocus = (): void => {
    this.focused = true;
    this.blink = this.scene.time.addEvent({
      delay: 500,
      loop: true,
      callback: () => this.caret.setVisible(!this.caret.visible),
    });
    this.drawBackground();
    this.updateSelection();
    this.emit("focus");
  };

  private onBlur = (): void => {
    this.focused = false;
    this.blink?.remove();
    this.blink = undefined;
    this.drawBackground();
    this.updateSelection();
    this.emit("blur");
  };

  private onSceneDown = (
    _pointer: Phaser.Input.Pointer,
    over: Phaser.GameObjects.GameObject[],
  ): void => {
    if (this.focused && !over.includes(this)) this.blur();
  };

  private onFieldDown(_pointer: Phaser.Input.Pointer, localX: number): void {
    if (this.props.disabled) return;
    if (this.showEye && localX >= this.props.width - this.padding - 34) {
      this.togglePasswordVisibility();
      return;
    }
    const x =
      localX - this.props.width / 2 - this.valueText.x + this.scrollOffset;
    this.focus();
    let low = 0;
    let high = this.value.length;
    while (low < high) {
      const mid = (low + high) >>> 1;
      if (x < (this.measure(mid) + this.measure(mid + 1)) / 2) high = mid;
      else low = mid + 1;
    }
    this.nativeInput.setSelectionRange(low, low);
    this.updateSelection();
  }

  private onKey = (event: KeyboardEvent): void => {
    event.stopPropagation();
    if (event.isComposing) return;
    if (event.key === "Enter" || event.key === "Escape") {
      event.preventDefault();
      if (event.key === "Escape") {
        this.blur();
        this.emit("cancel");
      } else if (!event.repeat) this.emit("submit");
    }
  };

  private normalize(text: string): string {
    const { type, maxLength } = this.props;
    const limit = Math.max(0, maxLength ?? text.length);
    return type === "otp"
      ? text.replace(/\D/g, "").slice(0, Math.min(6, limit))
      : text.slice(0, limit);
  }

  private onInput = (event: Event): void => {
    if (event instanceof InputEvent && event.isComposing) {
      this.renderValue();
      return;
    }
    const input = this.nativeInput;
    const value = this.normalize(input.value);
    if (input.value !== value) {
      const pos = this.normalize(
        input.value.slice(0, input.selectionStart ?? input.value.length),
      ).length;
      input.value = value;
      input.setSelectionRange(pos, pos);
    }
    if (this.props.value === value) return;
    this.syncValue();
    this.emit("change", value);
  };

  private syncValue(): void {
    this.props.value = this.value;
    this.renderValue();
  }

  private renderValue(): void {
    const masked = this.props.type === "password" && !this.passwordVisible;
    const text = masked ? "•".repeat(this.value.length) : this.value;
    const dark = this.appearance === "dark";
    this.valueText.setText(text || this.props.placeholder || "");
    const color = dark
      ? text
        ? "#fff8df"
        : "#efe3c4"
      : text
        ? "#302319"
        : "#424748";
    if (this.valueText.style.color !== color) this.valueText.setColor(color);
    this.updateSelection();
  }

  private measure(index: number): number {
    return this.valueText.context.measureText(
      this.valueText.text.slice(0, index),
    ).width;
  }

  private onSelectionChange = (): void => {
    if (this.focused) this.updateSelection();
  };

  private updateSelection = (): void => {
    const input = this.nativeInput;
    const start = this.measure(input.selectionStart ?? 0);
    const end = this.measure(input.selectionEnd ?? 0);
    const cursor = input.selectionDirection === "backward" ? start : end;
    const text = this.valueText;
    const width = Math.max(0, text.width - 2);
    // Negative padding scrolls the text inside a bounded canvas, even for long pastes.
    const scroll = this.focused
      ? Math.ceil(
          Math.max(
            0,
            cursor - width,
            Math.min(
              this.scrollOffset,
              cursor,
              this.measure(this.value.length) - width,
            ),
          ),
        )
      : 0;
    if (scroll !== this.scrollOffset) {
      this.scrollOffset = scroll;
      text.setPadding(-scroll, 0, 0, 0);
    }
    const left = Math.max(0, start - scroll);
    const right = Math.min(width, end - scroll);
    const selected = this.focused && right > left;
    this.selection.setVisible(selected);
    if (selected)
      this.selection
        .setPosition(text.x + left, text.y)
        .setSize(right - left, this.caret.height + 4);
    this.caret
      .setPosition(text.x + cursor - scroll + 1, text.y)
      .setVisible(this.focused);
  };

  public override destroy(fromScene?: boolean): void {
    this.nativeEvents.abort();
    this.blink?.remove();
    this.scene?.input.off("pointerdown", this.onSceneDown);
    this.nativeInput.value = "";
    this.nativeInput.remove();
    this.props.value = "";
    super.destroy(fromScene);
  }
}
