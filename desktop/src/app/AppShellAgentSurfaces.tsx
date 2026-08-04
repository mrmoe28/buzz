import { AgentManagementDialogs } from "@/features/agents/ui/AgentManagementDialogs";
import { RequestedAgentCreateDialogs } from "@/features/agents/ui/RequestedAgentCreateDialogs";
import { AgentSpeechStopButton } from "@/features/huddle/components/AgentSpeechStopButton";

/**
 * The always-mounted, prop-less agent surfaces: the speech stop control and the
 * two agent dialog hosts. They render alongside the routed content rather than
 * inside it so they survive navigation, and they are grouped here to keep
 * AppShell's tree readable as more of them appear.
 */
export function AppShellAgentSurfaces() {
  return (
    <>
      <AgentSpeechStopButton />
      <RequestedAgentCreateDialogs />
      <AgentManagementDialogs />
    </>
  );
}
