"use client";

export default function ErrorPage({ error, reset }: { error: Error & { digest?: string }; reset: () => void }) {
  const forbidden = error.message.startsWith("Not allowed");
  return (
    <div className="card">
      <div className="msg error">
        {forbidden ? "اس کام کی اجازت نہیں / You are not allowed to see this" : "کچھ غلط ہو گیا / Something went wrong"}
      </div>
      {!forbidden && <button onClick={reset}>دوبارہ کوشش / Try again</button>}
    </div>
  );
}
