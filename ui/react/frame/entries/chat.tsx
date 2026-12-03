import { mountTool } from "../host";
import { MessageCheck } from "../tools/MessageCheck";

mountTool("chat", "Messages", MessageCheck);
