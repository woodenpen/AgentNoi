// A reactive tree starts at its root on every tick. Leaves choose an intent.
// Only the caller commits it, so preview and delivery follow exactly the same path.
export type Status = "success" | "failure" | "running";
export interface Tick<T> {
  status: Status;
  intent?: T;
}
export type Behavior<C, T> = (facts: C) => Tick<T>;

export function behaviors<C, T>() {
  type Node = Behavior<C, T>;
  function branch(keepGoing: "success" | "failure", children: Node[]): Node {
    if (!children.length) throw new Error("A behavior branch needs children.");
    return (facts) => {
      let result: Tick<T> = { status: keepGoing };
      for (const child of children) {
        result = child(facts);
        if (result.status !== keepGoing) break;
      }
      return result;
    };
  }
  return {
    condition(test: (facts: C) => boolean): Node {
      return (facts) => ({ status: test(facts) ? "success" : "failure" });
    },
    action(intent: T, status: Status = "success"): Node {
      return () => ({ status, intent });
    },
    sequence: (...children: Node[]) => branch("success", children),
    selector: (...children: Node[]) => branch("failure", children),
  };
}
