import type { AgendaItem, Poll, Question } from "@lumio/shared";
import { Chip } from "@lumio/ui";
import { formatLength } from "@/lib/format";
import { matches } from "./transcript-logic";

/** What the meeting planned, asked and voted on, on the page it leaves behind. */

export function RecapAgenda({ items, query }: { items: AgendaItem[]; query: string }) {
  const shown = items.filter((item) => matches(query, item.title));
  if (shown.length === 0) {
    return null;
  }
  return (
    <section aria-labelledby="agenda-heading" className="flex flex-col gap-3">
      <h2 id="agenda-heading" className="text-18">
        Agenda
      </h2>
      <ol className="flex flex-col divide-y divide-line rounded-panel border border-line bg-surface">
        {shown.map((item) => (
          <li key={item.id} data-testid="recap-agenda-item" className="flex items-baseline justify-between gap-3 px-4 py-3 text-14">
            <span className="min-w-0 break-words font-medium">{item.title}</span>
            <span className="shrink-0 text-13 text-muted">
              Planned {item.minutes} min ·{" "}
              {item.spentSeconds > 0 ? `took ${formatLength(item.spentSeconds * 1000)}` : "not started"}
            </span>
          </li>
        ))}
      </ol>
    </section>
  );
}

export function RecapPolls({ polls, query }: { polls: Poll[]; query: string }) {
  const shown = polls.filter((poll) => matches(query, poll.question, ...poll.options.map((option) => option.text)));
  if (shown.length === 0) {
    return null;
  }
  return (
    <section aria-labelledby="polls-heading" className="flex flex-col gap-3">
      <h2 id="polls-heading" className="text-18">
        Polls
      </h2>
      <ul className="flex flex-col gap-3">
        {shown.map((poll) => (
          <li key={poll.id} data-testid="recap-poll" className="flex flex-col gap-2 rounded-panel border border-line bg-surface p-4">
            <p className="text-14 font-semibold">{poll.question}</p>
            <ul className="flex flex-col gap-1">
              {poll.options.map((option) => (
                <li key={option.id} className="flex justify-between gap-3 text-14">
                  <span className="min-w-0 break-words">{option.text}</span>
                  {option.votes === null ? null : (
                    <span className="shrink-0 text-muted">
                      {option.votes} {option.votes === 1 ? "vote" : "votes"}
                    </span>
                  )}
                </li>
              ))}
            </ul>
            <p className="text-12 text-muted">
              {poll.voters} {poll.voters === 1 ? "person" : "people"} voted
              {poll.options.some((option) => option.votes === null) ? " · results are visible to the host" : ""}
            </p>
          </li>
        ))}
      </ul>
    </section>
  );
}

export function RecapQuestions({ questions, query }: { questions: Question[]; query: string }) {
  const shown = questions.filter((question) => matches(query, question.text, question.authorName));
  if (shown.length === 0) {
    return null;
  }
  return (
    <section aria-labelledby="questions-heading" className="flex flex-col gap-3">
      <h2 id="questions-heading" className="text-18">
        Questions
      </h2>
      <ul className="flex flex-col divide-y divide-line rounded-panel border border-line bg-surface">
        {shown.map((question) => (
          <li key={question.id} data-testid="recap-question" className="flex flex-col gap-1 px-4 py-3">
            <p className="break-words text-14">{question.text}</p>
            <p className="flex flex-wrap items-center gap-2 text-12 text-muted">
              {question.authorName} · {question.votes} {question.votes === 1 ? "upvote" : "upvotes"}
              {question.answered ? <Chip className="text-teal">Answered</Chip> : null}
            </p>
          </li>
        ))}
      </ul>
    </section>
  );
}
