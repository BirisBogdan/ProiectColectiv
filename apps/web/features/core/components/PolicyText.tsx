import { inlineParts, type Policy } from "@/features/core/lib/policy";

function Inline({ text }: { text: string }) {
  return inlineParts(text).map((part, index) => {
    if (part.kind === "bold")
      return (
        <strong key={index} className="font-semibold text-fg">
          {part.text}
        </strong>
      );
    if (part.kind === "code")
      return (
        <code key={index} className="font-mono text-[0.9em]">
          {part.text}
        </code>
      );
    return part.text;
  });
}

/** The privacy policy. Tables become one card per row, so they read well on a phone too. */
export function PolicyText({ policy }: { policy: Policy }) {
  return (
    <article lang="ro" className="space-y-4 text-sm leading-relaxed text-fg-muted">
      {policy.blocks.map((block, index) => {
        switch (block.type) {
          case "title":
            return (
              <header key={index} className="space-y-1">
                <h1 className="text-2xl font-semibold tracking-tight text-fg">{block.text}</h1>
                <p className="note">Versiunea {policy.version}</p>
              </header>
            );
          case "heading":
            return (
              <h2 key={index} className="pt-4 text-lg font-semibold text-fg">
                {block.text}
              </h2>
            );
          case "paragraph":
            return (
              <p key={index}>
                <Inline text={block.text} />
              </p>
            );
          case "list":
            return (
              <ul key={index} className="list-disc space-y-1.5 pl-5">
                {block.items.map((item) => (
                  <li key={item}>
                    <Inline text={item} />
                  </li>
                ))}
              </ul>
            );
          case "table":
            return (
              <ul key={index} className="space-y-3">
                {block.rows.map(([name, ...rest]) => (
                  <li key={name} className="panel space-y-2 px-4 py-3">
                    <p className="font-semibold text-fg">
                      <Inline text={name} />
                    </p>
                    <dl className="space-y-1">
                      {rest.map((cell, column) => (
                        <div key={column}>
                          <dt className="inline font-medium text-fg">{block.head[column + 1]}: </dt>
                          <dd className="inline">
                            <Inline text={cell} />
                          </dd>
                        </div>
                      ))}
                    </dl>
                  </li>
                ))}
              </ul>
            );
        }
      })}
    </article>
  );
}
