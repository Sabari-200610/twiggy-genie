import { getAuthenticatedUserId } from "@/lib/auth/session";
import { trackOrder } from "@/lib/domain";
import { unauthorizedError } from "@/lib/http";

export const dynamic = "force-dynamic";

export async function GET(
  req: Request,
  context: { params: Promise<{ id: string }> }
) {
  const userId = await getAuthenticatedUserId(req);
  if (!userId) return unauthorizedError();

  const { id } = await context.params;
  const encoder = new TextEncoder();

  const stream = new ReadableStream({
    async start(controller) {
      let closed = false;
      req.signal.addEventListener("abort", () => {
        closed = true;
        try {
          controller.close();
        } catch {}
      });

      const sendEvent = (event: string, data: unknown) => {
        if (closed) return;
        controller.enqueue(
          encoder.encode(`event: ${event}\ndata: ${JSON.stringify(data)}\n\n`)
        );
      };

      try {
        // Push immediate snapshot, then poll every 5s up to 50s (EventSource auto-reconnects)
        for (let i = 0; i < 10 && !closed; i++) {
          const order = await trackOrder(userId, id);
          sendEvent("status", order);
          if (order.status === "DELIVERED" || order.status === "CANCELLED") {
            break;
          }
          await new Promise((r) => setTimeout(r, 5000));
        }
      } catch (err) {
        sendEvent("error", {
          message: err instanceof Error ? err.message : "Order stream error",
        });
      } finally {
        if (!closed) {
          controller.close();
        }
      }
    },
  });

  return new Response(stream, {
    headers: {
      "Content-Type": "text/event-stream; charset=utf-8",
      "Cache-Control": "no-cache, no-transform",
      Connection: "keep-alive",
    },
  });
}
