import Phaser from "phaser";
import { SceneKeys } from "@/constants/SceneKeys";
import { AuthController } from "@/ui/controllers/AuthController";
import { UITheme } from "@/ui/core/UITheme";
import { AssetButton } from "@/ui/primitives/AssetButton";
import { AssetPanel } from "@/ui/primitives/AssetPanel";
import { AssetsTextInput } from "@/ui/primitives/AssetsTextInput";
import { RibbonHeader } from "@/ui/primitives/RibbonHeader";

const PANEL_WIDTH = 540;
const PANEL_HEIGHT = 580;

export class AuthScene extends Phaser.Scene {
  private controller!: AuthController;
  private formContainer!: Phaser.GameObjects.Container;
  private header!: RibbonHeader;
  private feedback!: Phaser.GameObjects.Text;

  constructor() {
    super({ key: SceneKeys.AUTH });
  }

  create(): void {
    this.controller = new AuthController();
    const backdrop = this.add
      .rectangle(0, 0, 1, 1, 0x000000, 0.6)
      .setOrigin(0)
      .setInteractive();
    const panel = new AssetPanel(this, 0, 0, {
      width: PANEL_WIDTH,
      height: PANEL_HEIGHT,
      textureKey: "woodTable",
      frameMode: "tile-nine",
    });
    this.header = new RibbonHeader(this, -10, -204, { width: 356, text: "" });
    const close = new AssetButton(this, 188, -204, {
      label: "",
      width: 44,
      height: 44,
      noBackground: true,
      iconKey: "closeIcon",
      iconSize: 36,
    }).on("click", this.close, this);
    this.formContainer = this.add.container();
    this.feedback = this.add
      .text(0, 92, "", {
        fontFamily: UITheme.fonts.body,
        fontSize: 16,
        fontStyle: "bold",
        color: "#fff2cb",
        align: "center",
        wordWrap: { width: 384 },
        shadow: { offsetY: 2, color: "#302319", fill: true },
      })
      .setOrigin(0.5);
    const dialog = this.add.container(0, 0, [
      panel,
      this.header,
      close,
      this.formContainer,
      this.feedback,
    ]);

    const layout = () => {
      const { width, height } = this.scale;
      backdrop.setSize(width, height);
      backdrop.input!.hitArea.setSize(width, height);
      dialog
        .setPosition(width / 2, height / 2)
        .setScale(Math.min(width / PANEL_WIDTH, height / PANEL_HEIGHT));
    };
    layout();
    this.scale.on("resize", layout);
    this.input.keyboard?.on("keydown-ESC", this.close, this);
    this.events.once("shutdown", () => {
      this.scale.off("resize", layout);
      this.input.keyboard?.off("keydown-ESC", this.close, this);
    });
    this.renderForm();
  }

  private close(): void {
    this.scene.resume(SceneKeys.MAIN_MENU);
    this.scene.stop();
  }

  private renderForm(): void {
    this.formContainer.removeAll(true);
    this.feedback.setText("");
    const mode = this.controller.mode;
    switch (mode) {
      case "login":
      case "signup":
        this.renderCredentials(mode);
        break;
      case "forgot-password":
      case "reset-password":
        this.renderRecovery(mode);
        break;
      case "verify-signup":
      case "verify-recovery":
        this.renderOtp();
        break;
    }
    if (mode === "login") {
      this.link(49, "Forgot password?", "forgot-password");
      this.link(202, "Create an account", "signup");
    } else {
      this.link(202, "Back to sign in", "login");
    }
  }

  private renderCredentials(mode: "login" | "signup"): void {
    const controller = this.controller;
    const signup = mode === "signup";
    this.header.setProps({ text: signup ? "CREATE ACCOUNT" : "SIGN IN" });
    const email = this.field(signup ? -114 : -106, "Email", "email");
    const password = this.field(signup ? -34 : -4, "Password", "password");
    const confirm = signup
      ? this.field(46, "Confirm password", "password")
      : undefined;
    email.on("submit", () => password.focus());
    if (confirm) {
      password.setProps({ placeholder: "At least 12 characters" });
      password.on("submit", () => confirm.focus());
    }

    const fields = [email, password, confirm];
    for (const field of fields) {
      field?.on("change", () => this.feedback.setText(""));
    }

    const submit = async (): Promise<void> => {
      if (controller.isLoading) return;

      setDisabled(true);
      this.feedback.setText("Please wait...");

      const ok = confirm
        ? await controller.signup(email.value, password.value, confirm.value)
        : await controller.login(email.value, password.value);

      // The user may have closed and reopened the dialog during the request.
      if (controller !== this.controller || !this.scene.isActive()) return;
      if (!ok) {
        setDisabled(false);
        this.feedback.setText(controller.error);
      } else if (signup) {
        this.renderForm();
      } else {
        this.close();
      }
    };

    const button = this.action(signup ? "SIGN UP" : "SIGN IN", submit);
    const controls = [button, ...fields];
    const setDisabled = (disabled: boolean) => {
      for (const control of controls) control?.setProps({ disabled });
    };
    (confirm ?? password).on("submit", submit);

    if (signup) return;
    button.setProps({ width: 216 });
    button.setX(-64);

    const providers = [
      ["google", "Google", "Google_SignIn_Light", 84],
      ["facebook", "Facebook", "Facebook_SignIn", 148],
    ] as const;

    for (const [provider, label, textureKey, x] of providers) {
      const socialButton = new AssetButton(this, x, button.y, {
        width: 48,
        height: provider === "google" ? 48 : 50,
        textureKey,
        mode: "image",
      });

      this.formContainer.add(socialButton);
      controls.push(socialButton);

      socialButton.on("click", () => {
        if (controller.isLoading) return;

        setDisabled(true);
        this.feedback.setText(`Opening ${label}...`);

        if (!controller.startOAuth(provider)) {
          setDisabled(false);
          this.feedback.setText(controller.error);
        }
      });
    }

    const onPageShow = (event: PageTransitionEvent) => {
      if (!event.persisted || !controller.resetOAuth()) return;

      setDisabled(false);
      this.feedback.setText("");
    };

    window.addEventListener("pageshow", onPageShow);

    button.once(Phaser.GameObjects.Events.DESTROY, () => {
      window.removeEventListener("pageshow", onPageShow);
    });
  }

  private renderOtp(): void {
    const controller = this.controller;
    this.header.setProps({ text: "VERIFY EMAIL" });

    const code = this.field(-78, "6-digit email code", "otp");
    code.on("change", () => this.feedback.setText(""));

    const run = async (action: "verify" | "resend"): Promise<void> => {
      const resending = action === "resend";
      if (controller.isLoading || (resending && !controller.canResend)) return;

      code.setProps({ disabled: true });
      verify.setProps({ disabled: true });
      resend.setProps({ disabled: true });
      this.feedback.setText(resending ? "Sending code..." : "Verifying...");

      const ok = resending
        ? await controller.resendOtp()
        : await controller.verifyOtp(code.value);

      if (controller !== this.controller || !this.scene.isActive()) return;

      if (ok && !resending) {
        if (controller.mode === "reset-password") this.renderForm();
        else this.close();
        return;
      }

      if (ok) code.clear();
      this.feedback.setText(
        ok ? controller.message || "Check your email." : controller.error,
      );
      code.setProps({ disabled: false });
      verify.setProps({ disabled: false });
      refreshResend();
    };

    const submit = () => run("verify");
    const verify = this.action("VERIFY", submit);
    code.on("submit", submit);
    const resend = this.action("RESEND", () => run("resend")).setY(20);

    const refreshResend = () => {
      const seconds = controller.resendSecondsRemaining;
      resend.setProps({
        label: seconds > 0 ? `RESEND IN ${seconds}S` : "RESEND CODE",
        disabled: !controller.canResend,
      });
    };

    refreshResend();
    const timer = this.time.addEvent({
      delay: 1000,
      loop: true,
      callback: refreshResend,
    });
    resend.once(Phaser.GameObjects.Events.DESTROY, () => timer.remove());
  }

  private renderRecovery(mode: "forgot-password" | "reset-password"): void {
    const controller = this.controller;
    const reset = mode === "reset-password";
    this.header.setProps({ text: reset ? "RESET PASSWORD" : "RECOVERY" });

    const first = reset
      ? this.field(-92, "New password", "password")
      : this.field(-32, "Email", "email");
    const confirm = reset
      ? this.field(12, "Confirm password", "password")
      : undefined;

    if (confirm) {
      first.setProps({ placeholder: "At least 12 characters" });
      first.on("submit", () => confirm.focus());
    } else {
      this.feedback.setText("We'll email you a 6-digit code.");
    }

    const clearFeedback = () => this.feedback.setText("");
    first.on("change", clearFeedback);
    confirm?.on("change", clearFeedback);

    const submit = async (): Promise<void> => {
      if (controller.isLoading) return;
      const controls = [first, confirm, button];
      for (const control of controls) control?.setProps({ disabled: true });
      this.feedback.setText(reset ? "Saving..." : "Sending code...");

      const ok = confirm
        ? await controller.resetPassword(first.value, confirm.value)
        : await controller.forgotPassword(first.value);

      if (controller !== this.controller || !this.scene.isActive()) return;

      // An expired or spent recovery grant also returns the player to verification.
      if (controller.mode !== mode) {
        this.renderForm();
      } else {
        for (const control of controls) control?.setProps({ disabled: false });
      }
      this.feedback.setText(ok ? controller.message : controller.error);
    };

    const button = this.action(reset ? "SAVE" : "SEND CODE", submit);
    (confirm ?? first).on("submit", submit);
  }

  private field(
    y: number,
    label: string,
    type: "email" | "password" | "otp",
  ): AssetsTextInput {
    const field = new AssetsTextInput(this, 0, y, {
      width: 384,
      height: this.controller.mode === "signup" ? 48 : 64,
      textureKey: "Button_Blue_3Slides",
      label,
      type,
      autocomplete:
        type === "password" && this.controller.mode !== "login"
          ? "new-password"
          : undefined,
    });
    this.formContainer.add(field);
    return field;
  }

  private action(label: string, submit: () => void): AssetButton {
    const button = new AssetButton(this, 0, 146, {
      label,
      width: 280,
      height: 60,
      textureKey: "Button_Blue_3Slides",
      mode: "three-slice",
    });
    button.on("click", submit);
    this.formContainer.add(button);
    return button;
  }

  private link(
    y: number,
    label: string,
    mode: "login" | "signup" | "forgot-password",
  ): void {
    const link = this.add
      .text(0, y, label, {
        fontFamily: UITheme.fonts.body,
        fontSize: 20,
        fontStyle: "bold",
        color: "#fff2cb",
        padding: { x: 12, y: 8 },
        shadow: { offsetY: 2, color: "#302319", fill: true },
      })
      .setOrigin(0.5)
      .setInteractive({ useHandCursor: true });
    link.on("pointerup", () => {
      if (this.controller.isLoading) return;
      this.controller.setMode(mode);
      this.renderForm();
    });
    this.formContainer.add(link);
  }
}
