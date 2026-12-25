import { NextResponse } from "next/server";

const WANDBOX_COMPILERS: Record<string, string> = {
  python: "cpython-3.10.15",
  javascript: "nodejs-20.17.0",
  typescript: "typescript-5.5.2",
  sql: "sqlite-3.45.3",
  c: "gcc-head-c",
  cpp: "gcc-head",
  java: "openjdk-head",
};

export async function POST(req: Request) {
  try {
    const body = await req.json();
    const language = String(body.language || "").toLowerCase();
    const compiler = body.compiler || WANDBOX_COMPILERS[language];

    if (!compiler) {
      return NextResponse.json(
        {
          error: `Unsupported language "${body.language || "plaintext"}". Switch language to Python, JavaScript, TypeScript, or SQL to run.`,
        },
        { status: 400 }
      );
    }

    const res = await fetch("https://wandbox.org/api/compile.json", {
      method: "POST",
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify({
        compiler,
        code: body.code,
        stdin: body.stdin || "",
      }),
    });

    if (!res.ok) {
      return NextResponse.json(
        { error: "Failed to communicate with execution engine." },
        { status: res.status }
      );
    }

    const data = await res.json();
    const output = data.program_output || data.program_message || "";
    const stderr = data.program_error || data.compiler_error || data.compiler_message || "";

    return NextResponse.json({
      ...data,
      output,
      stderr,
    });
  } catch (error: any) {
    console.error("Execution error:", error);
    return NextResponse.json(
      { error: "Internal server error during execution", details: error.message },
      { status: 500 }
    );
  }
}
