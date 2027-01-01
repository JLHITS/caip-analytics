import VideoGuide from './VideoGuide';
import chapters from './reportMakerChapters.json';
import { guides } from './paths';

export default function ReportMakerGuide() {
  return (
    <VideoGuide guide={guides.reportMaker} chapters={chapters} length="1 min 4 sec"
      title={<>SystmOne <span>Report Maker</span></>}
      summary="Describe who to include in plain English, review the criteria and download a draft clinical report."
      note="The tool is currently available to approved CAIP administrators. Use anonymous criteria only. Always check and test your reports before using them."
      narrator="OpenAI Sound" />
  );
}
