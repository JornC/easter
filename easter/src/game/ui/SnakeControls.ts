const KEY_MAP = `- - 8 - -   - - I - -
7 - - - 9   U - - - O
4 - - - 6   J - - - L
- - 5 - -   - - K - -`;

export class SnakeControls {
  private root: HTMLDivElement;
  private level: HTMLDivElement;
  private goal: HTMLDivElement;
  private fruit: HTMLDivElement;
  private message: HTMLDivElement;
  private button: HTMLButtonElement;

  constructor(container: HTMLElement, onStart: () => void) {
    this.root = document.createElement("div");
    this.root.style.cssText = `
      display: flex;
      flex-direction: column;
      gap: 0.6rem;
    `;

    const instructions = document.createElement("div");
    instructions.style.cssText = `
      font-size: 0.8rem;
      color: #666;
      line-height: 1.4;
      padding: 0.5rem;
      background: #f5f5f5;
      border-radius: 0.3rem;
    `;
    instructions.innerHTML = `
      <strong>AERIUS Snake!</strong><br>
      Eat the hexagon fruit, do not bite yourself.<br>
      <br>
      <strong>Controls:</strong><br>
      The numpad, or the letter keys
    `;
    const keys = document.createElement("pre");
    keys.textContent = KEY_MAP;
    keys.style.cssText = `
      margin: 0.4rem 0 0;
      font-size: 0.8rem;
      color: #333;
    `;
    instructions.appendChild(keys);

    const status = document.createElement("div");
    status.style.cssText = `
      font-size: 0.9rem;
      color: #333;
      line-height: 1.4;
    `;
    this.level = document.createElement("div");
    this.level.style.fontWeight = "bold";
    this.goal = document.createElement("div");
    this.fruit = document.createElement("div");
    status.append(this.level, this.goal, this.fruit);

    this.message = document.createElement("div");
    this.message.style.cssText = `
      min-height: 1.5rem;
      text-align: center;
      font-size: 1.2rem;
      font-weight: bold;
      white-space: pre-line;
    `;

    this.button = document.createElement("button");
    this.button.onclick = () => onStart();
    this.button.style.cssText = `
      padding: 0.8rem 1.2rem;
      border: none;
      border-radius: 0.5rem;
      background: #4CAF50;
      color: white;
      font-size: 1rem;
      cursor: pointer;
      font-weight: bold;
      text-shadow: 1px 1px 1px rgba(0, 0, 0, 0.2);
    `;

    this.root.append(instructions, status, this.message, this.button);
    container.appendChild(this.root);
  }

  setLevel(level: number, levels: number, goal: number): void {
    this.level.textContent = `Level ${level} of ${levels}`;
    this.goal.textContent = `Goal: eat ${goal} pieces of hexagon fruit.`;
  }

  setFruit(eaten: number, goal: number): void {
    this.fruit.textContent = `Fruit: ${eaten} / ${goal}`;
  }

  setMessage(text: string, color: string = "#333"): void {
    this.message.textContent = text;
    this.message.style.color = color;
  }

  // Hides the button when there is no label
  setButton(label: string | null): void {
    this.button.textContent = label ?? "";
    this.button.style.display = label ? "" : "none";
    // A hidden button keeps focus, so Enter or Space would press it again
    if (!label) this.button.blur();
  }

  dispose(): void {
    this.root.remove();
  }
}
