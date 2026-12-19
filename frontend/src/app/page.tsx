"use client";

import { useState } from "react";
import {
  BookOpen,
  Upload,
  Brain,
  Headphones,
  PlayCircle
} from "lucide-react";

export default function Home() {
  const [videoName, setVideoName] = useState("");

  return (
    <main className="min-h-screen bg-slate-950 text-white p-8">

      <nav className="flex justify-between items-center mb-16">
        <h1 className="text-3xl font-bold text-blue-400">
          DrishtiAI
        </h1>

        <p className="text-slate-400">
          Accessible Learning Platform
        </p>
      </nav>

      <section className="max-w-5xl mx-auto">

        <h2 className="text-4xl font-bold mb-4">
          Learn without limitations.
        </h2>

        <p className="text-slate-400 mb-10">
          Transform educational content into an accessible
          learning experience with AI.
        </p>

        <div className="grid md:grid-cols-3 gap-6 mb-12">

          <Feature
            icon={<BookOpen />}
            title="Accessible Videos"
            description="Understand educational videos through contextual descriptions."
          />

          <Feature
            icon={<Headphones />}
            title="Audio Descriptions"
            description="Listen to important visual information."
          />

          <Feature
            icon={<Brain />}
            title="AI Learning Assistant"
            description="Ask questions about the lesson and understand concepts."
          />

        </div>

        <div className="bg-slate-900 border border-slate-800 rounded-2xl p-8">

          <h3 className="text-xl font-semibold mb-4">
            Start learning
          </h3>

          <input
            type="text"
            placeholder="Enter video title"
            value={videoName}
            onChange={(e) => setVideoName(e.target.value)}
            className="w-full bg-slate-800 p-3 rounded-lg mb-4 outline-none"
          />

          <button
            disabled={!videoName.trim()}
            className="bg-blue-600 hover:bg-blue-700 disabled:opacity-50 px-6 py-3 rounded-lg flex gap-2 items-center"
          >
            <Upload size={18} />
            Add learning video
          </button>

        </div>

        <div className="mt-12">
          <h3 className="text-xl font-semibold mb-5">
            Your learning space
          </h3>

          <div className="border border-slate-800 rounded-xl p-6 text-slate-400 flex gap-3 items-center">
            <PlayCircle />
            Your uploaded videos will appear here.
          </div>
        </div>

      </section>

    </main>
  );
}

function Feature({
  icon,
  title,
  description
}: {
  icon: React.ReactNode;
  title: string;
  description: string;
}) {
  return (
    <div className="bg-slate-900 border border-slate-800 p-6 rounded-xl">
      <div className="text-blue-400 mb-4">
        {icon}
      </div>

      <h3 className="font-semibold text-lg mb-2">
        {title}
      </h3>

      <p className="text-slate-400 text-sm">
        {description}
      </p>
    </div>
  );
}