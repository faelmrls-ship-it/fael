
const EMAIL_WORKER_URL = "https://morales.fael-mrls.workers.dev";

export async function sendBorrowNotification(borrowing) {
  try {
    const response = await fetch(EMAIL_WORKER_URL, {
      method: "POST",
      headers: {
        "Content-Type": "application/json"
      },
      body: JSON.stringify({
        borrowerName: borrowing.borrowerName,
        borrowerId: borrowing.borrowerId,
        borrowerContact: borrowing.borrowerContact,
        equipmentName: borrowing.equipmentName,
        quantity: borrowing.quantity,
        borrowDate: borrowing.borrowDate,
        dueDate: borrowing.dueDate
      })
    });

    const result = await response.json();

    if (!response.ok) {
      throw new Error(result.error || "Email notification failed.");
    }

    console.log("Borrow notification sent successfully.");
    return true;

  } catch (error) {
    console.error("Email notification error:", error);
    return false;
  }
}

