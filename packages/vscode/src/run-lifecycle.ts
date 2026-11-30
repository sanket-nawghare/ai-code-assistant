export type CancelActiveRun = (reason?: string) => Promise<void>;

/** Keeps extension activation state independent from any individual SDK run. */
export class RunLifecycle {
  #cancel: CancelActiveRun | undefined;
  #disposed = false;

  get active(): boolean {
    return this.#cancel !== undefined;
  }

  begin(cancel: CancelActiveRun): () => void {
    if (this.#disposed) throw new Error("Extension runtime is disposed.");
    if (this.#cancel) throw new Error("An assistant run is already active.");
    this.#cancel = cancel;
    let current = true;
    return () => {
      if (!current) return;
      current = false;
      if (this.#cancel === cancel) this.#cancel = undefined;
    };
  }

  async cancel(reason = "Cancelled from VS Code"): Promise<boolean> {
    if (!this.#cancel) return false;
    await this.#cancel(reason);
    return true;
  }

  async dispose(): Promise<void> {
    if (this.#disposed) return;
    this.#disposed = true;
    const cancel = this.#cancel;
    this.#cancel = undefined;
    if (cancel) await cancel("VS Code extension host unloaded");
  }
}
