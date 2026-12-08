'use client';

import { ChevronDown } from 'lucide-react';
import {
  DialogContent,
  DialogDescription,
  DialogHeader,
  DialogTitle,
} from './ui/dialog';

const questions = [
  {
    question: 'How long does a session last?',
    answer: 'Each session ends automatically after 10 minutes; choose Start again to continue.',
  },
  {
    "question": "How do I start a conversation?",
    "answer": "Choose Start event reminder and allow microphone access when your browser asks. Speak in English and describe what you need. You can mute the microphone or end the conversation with the voice controls."
  },
  {
    "question": "What should I say?",
    "answer": "Agree to hear the reminder, ask a schedule or agenda question, or say whether you plan to attend. Try: “Yes, please remind me. What time is it in California?” You can say no or remain undecided."
  },
  {
    "question": "What is this assistant intended to do?",
    "answer": "It demonstrates an inbound reminder for Building better customer conversations, a fictional webinar. The event card shows the stored schedule, agenda, and local time and offers a calendar download."
  },
  {
    "question": "Can it set my own reminder or register me?",
    "answer": "You can confirm a sandbox RSVP for a valid sample invitation and download an .ics file for your calendar. A real registration or reminder requires an organizer’s service."
  },
  {
    "question": "Where is the join link or recording?",
    "answer": "Confirm Yes or Maybe with a verified invitation to see the sample join link in the event card. Recording is planned in the fictional example."
  },
  {
    "question": "Can I change what I said?",
    "answer": "Yes. Choose Yes, No, or Maybe in the event card, then confirm to update the single current sandbox RSVP."
  },
  {
    "question": "What if my microphone does not work?",
    "answer": "Check that microphone access is allowed for this page and that the correct input device is selected in your browser or system settings. Make sure the microphone is not muted, then try Start event reminder again."
  }
];

export function ScenarioFaq() {
  return (
    <DialogContent className="demo-inspector demo-faq-drawer">
      <DialogHeader className="demo-faq-heading">
        <DialogTitle>Frequently asked questions</DialogTitle>
        <DialogDescription>How to get started, what to ask, and what to expect.</DialogDescription>
      </DialogHeader>
      <div className="demo-faq-list">
        {questions.map(({ question, answer }) => (
          <details className="demo-faq-item" key={question}>
            <summary>
              <span>{question}</span>
              <ChevronDown className="demo-faq-chevron" size={16} aria-hidden="true" />
            </summary>
            <p>{answer}</p>
          </details>
        ))}
      </div>
    </DialogContent>
  );
}
