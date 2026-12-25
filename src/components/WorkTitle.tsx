import { Fragment } from "react";

// Tireli kelimeler (ör. Thing-Power) geniş ekranda satır sonunda bölünmesin.
export default function WorkTitle({ text }: { text: string }) {
  return text.split(/(\s+)/).map((part, index) =>
    part.includes("-") ? (
      <span key={index} className="title-keep">
        {part}
      </span>
    ) : (
      <Fragment key={index}>{part}</Fragment>
    )
  );
}
