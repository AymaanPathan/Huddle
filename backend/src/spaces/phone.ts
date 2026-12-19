/** Reaches real people. Only live spaces use it. */
export interface SpacePhone {
  text(to: string, body: string): Promise<void>;
  /** Calls someone and asks them about a task. What is said is decided when they answer. */
  call(to: string, about: { space: string; task: string; member: string }): Promise<void>;
}
