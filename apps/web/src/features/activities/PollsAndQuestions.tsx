import type { Poll, Question } from "@lumio/shared";
import { Button, Chip, cn, Tabs, TabsContent, TabsList, TabsTrigger, TextField } from "@lumio/ui";
import { ArrowBigUp, Plus, X } from "lucide-react";
import { useState, type FormEvent } from "react";
import { Loading } from "./AgendaPanel";
import { useActivities, useActivityAction } from "./use-activities";

/** The "Polls & Q&A" tab of the side panel. */
export function PollsAndQuestions({ isHost }: { isHost: boolean }) {
  const activities = useActivities();
  const [tab, setTab] = useState("polls");
  if (!activities.data) {
    return <Loading failed={activities.isError} />;
  }
  const { polls, questions } = activities.data;
  const open = questions.filter((question) => !question.answered).length;

  return (
    <Tabs value={tab} onValueChange={setTab} className="flex min-h-0 flex-1 flex-col">
      <TabsList aria-label="Polls and questions" className="px-3 pt-1">
        <TabsTrigger value="polls">Polls{polls.length > 0 ? ` (${polls.length})` : ""}</TabsTrigger>
        <TabsTrigger value="questions">Q&A{open > 0 ? ` (${open})` : ""}</TabsTrigger>
      </TabsList>
      <TabsContent value="polls" className="flex min-h-0 flex-1 flex-col gap-3 overflow-y-auto p-3">
        {isHost ? <NewPoll /> : null}
        {polls.length === 0 ? <p className="px-1 text-14 text-muted">No polls yet.</p> : null}
        {[...polls].reverse().map((poll) => (
          <PollCard key={poll.id} poll={poll} isHost={isHost} />
        ))}
      </TabsContent>
      <TabsContent value="questions" className="flex min-h-0 flex-1 flex-col gap-3 overflow-y-auto p-3">
        <Ask />
        {questions.length === 0 ? <p className="px-1 text-14 text-muted">No questions yet. Ask the first one.</p> : null}
        <ul aria-label="Questions" className="flex flex-col gap-2">
          {questions.map((question) => (
            <QuestionRow key={question.id} question={question} isHost={isHost} />
          ))}
        </ul>
      </TabsContent>
    </Tabs>
  );
}

function NewPoll() {
  const act = useActivityAction();
  const [writing, setWriting] = useState(false);
  const [question, setQuestion] = useState("");
  const [options, setOptions] = useState(["", ""]);
  const [multiple, setMultiple] = useState(false);
  const [busy, setBusy] = useState(false);

  async function start(event: FormEvent) {
    event.preventDefault();
    setBusy(true);
    const filled = options.map((option) => option.trim()).filter(Boolean);
    if (await act("/polls", "POST", { question, options: filled, multiple })) {
      setQuestion("");
      setOptions(["", ""]);
      setMultiple(false);
      setWriting(false);
    }
    setBusy(false);
  }

  if (!writing) {
    return (
      <Button variant="accent" icon={<Plus aria-hidden className="size-4" />} onClick={() => setWriting(true)}>
        New poll
      </Button>
    );
  }

  return (
    <form aria-label="New poll" onSubmit={(event) => void start(event)} className="flex flex-col gap-3 rounded-card border border-line p-3">
      <TextField label="Question" value={question} onChange={(event) => setQuestion(event.target.value)} maxLength={200} required autoFocus />
      {options.map((option, index) => (
        <div key={index} className="flex items-end gap-2">
          <div className="min-w-0 flex-1">
            <TextField
              label={`Option ${index + 1}`}
              value={option}
              maxLength={100}
              required={index < 2}
              onChange={(event) => setOptions(options.map((other, i) => (i === index ? event.target.value : other)))}
            />
          </div>
          {options.length > 2 ? (
            <Button variant="ghost" aria-label={`Remove option ${index + 1}`} icon={<X aria-hidden className="size-4" />} onClick={() => setOptions(options.filter((_, i) => i !== index))} />
          ) : null}
        </div>
      ))}
      {options.length < 8 ? (
        <Button variant="ghost" size="sm" icon={<Plus aria-hidden className="size-4" />} onClick={() => setOptions([...options, ""])}>
          Add option
        </Button>
      ) : null}
      <label className="flex min-h-11 items-center gap-3 text-14">
        <input type="checkbox" className="size-5 accent-accent" checked={multiple} onChange={(event) => setMultiple(event.target.checked)} />
        Allow more than one answer
      </label>
      <div className="flex justify-end gap-2">
        <Button variant="ghost" onClick={() => setWriting(false)}>
          Cancel
        </Button>
        <Button type="submit" variant="accent" loading={busy}>
          Start poll
        </Button>
      </div>
    </form>
  );
}

function PollCard({ poll, isHost }: { poll: Poll; isHost: boolean }) {
  const act = useActivityAction();
  const [picked, setPicked] = useState<string[]>(poll.myVotes);
  const [changing, setChanging] = useState(false);
  const [busy, setBusy] = useState(false);
  const voting = !poll.closed && (poll.myVotes.length === 0 || changing);

  function pick(id: string, on: boolean) {
    if (!poll.multiple) {
      setPicked([id]);
      return;
    }
    setPicked(on ? [...picked, id] : picked.filter((other) => other !== id));
  }

  async function vote(event: FormEvent) {
    event.preventDefault();
    setBusy(true);
    if (await act(`/polls/${poll.id}/vote`, "POST", { optionIds: picked })) {
      setChanging(false);
    }
    setBusy(false);
  }

  return (
    <article data-testid="poll" aria-label={poll.question} className="flex flex-col gap-3 rounded-card border border-line p-3">
      <header className="flex flex-col gap-1">
        <h3 className="break-words text-14 font-semibold">{poll.question}</h3>
        <p className="text-12 text-muted">
          {poll.voters} {poll.voters === 1 ? "vote" : "votes"} · anonymous{poll.closed ? " · closed" : ""}
          {poll.multiple && !poll.closed ? " · pick any" : ""}
        </p>
      </header>
      <form onSubmit={(event) => void vote(event)} className="flex flex-col gap-2">
        {poll.options.map((option) => {
          const share = option.votes !== null && poll.voters > 0 ? option.votes / poll.voters : 0;
          const count = option.votes === null ? null : <span className="shrink-0 tabular-nums text-muted">{option.votes}</span>;
          return voting ? (
            <label key={option.id} className="flex min-h-11 items-center gap-3 rounded-control bg-raised px-3 text-14">
              <input
                type={poll.multiple ? "checkbox" : "radio"}
                name={poll.id}
                className="size-5 accent-accent"
                checked={picked.includes(option.id)}
                onChange={(event) => pick(option.id, event.target.checked)}
              />
              <span className="min-w-0 flex-1 break-words">{option.text}</span>
              {count}
            </label>
          ) : (
            <div key={option.id} data-testid="poll-result" className="relative flex min-h-11 items-center gap-3 overflow-hidden rounded-control border border-line px-3 text-14">
              <span aria-hidden className="absolute inset-y-0 left-0 bg-raised" style={{ width: `${share * 100}%` }} />
              <span className="relative min-w-0 flex-1 break-words">
                {option.text}
                {poll.myVotes.includes(option.id) ? <span className="text-muted"> · your vote</span> : null}
              </span>
              <span className="relative">{count}</span>
            </div>
          );
        })}
        <div className="flex flex-wrap justify-end gap-2">
          {isHost && !poll.closed ? (
            <Button size="sm" variant="ghost" onClick={() => void act(`/polls/${poll.id}/close`, "POST")}>
              Close poll
            </Button>
          ) : null}
          {!poll.closed && !voting ? (
            <Button size="sm" variant="ghost" onClick={() => setChanging(true)}>
              Change vote
            </Button>
          ) : null}
          {voting ? (
            <Button type="submit" size="sm" variant="accent" loading={busy} disabled={picked.length === 0}>
              Vote
            </Button>
          ) : null}
        </div>
      </form>
    </article>
  );
}

function Ask() {
  const act = useActivityAction();
  const [text, setText] = useState("");
  const [busy, setBusy] = useState(false);

  async function ask(event: FormEvent) {
    event.preventDefault();
    setBusy(true);
    if (await act("/questions", "POST", { text })) {
      setText("");
    }
    setBusy(false);
  }

  return (
    <form onSubmit={(event) => void ask(event)} className="flex items-end gap-2">
      <div className="min-w-0 flex-1">
        <TextField label="Ask a question" value={text} onChange={(event) => setText(event.target.value)} maxLength={500} required />
      </div>
      <Button type="submit" variant="accent" loading={busy}>
        Ask
      </Button>
    </form>
  );
}

function QuestionRow({ question, isHost }: { question: Question; isHost: boolean }) {
  const act = useActivityAction();
  return (
    <li data-testid="question" className={cn("flex gap-3 rounded-card border border-line p-3", question.answered && "opacity-70")}>
      <Button
        size="sm"
        variant={question.voted ? "accent" : "default"}
        aria-pressed={question.voted}
        aria-label={`Upvote: ${question.text} (${question.votes})`}
        className="h-fit flex-col gap-0"
        onClick={() => void act(`/questions/${question.id}/vote`, "POST")}
      >
        <ArrowBigUp aria-hidden className="size-4" />
        {question.votes}
      </Button>
      <div className="flex min-w-0 flex-1 flex-col gap-1.5">
        <p className="break-words text-14">{question.text}</p>
        <p className="flex flex-wrap items-center gap-2 text-12 text-muted">
          {question.mine ? "You" : question.authorName}
          {question.answered ? <Chip className="text-teal">Answered</Chip> : null}
        </p>
        {isHost || question.mine ? (
          <div className="flex flex-wrap gap-2">
            {isHost ? (
              <Button size="sm" variant="ghost" onClick={() => void act(`/questions/${question.id}/answered`, "POST", { answered: !question.answered })}>
                {question.answered ? "Reopen" : "Mark answered"}
              </Button>
            ) : null}
            <Button size="sm" variant="ghost" onClick={() => void act(`/questions/${question.id}`, "DELETE")}>
              Remove
            </Button>
          </div>
        ) : null}
      </div>
    </li>
  );
}
