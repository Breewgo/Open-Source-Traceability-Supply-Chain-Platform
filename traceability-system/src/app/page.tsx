import { redirect } from "next/navigation";

export default function Home() {
    /* In the long term we would want our home page to define our product
      vision and try to sell what we do to potential companies. For now,
      it is not within our scope so I will temporarily redirect to the login page.*/
    redirect("/login");
}
