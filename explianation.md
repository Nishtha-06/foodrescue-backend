Sure. In **very simple words**, this is what we have done in FoodRescue so far:

### 1. Users can create accounts
We made two types of accounts:

- **User** → person who wants food
- **Provider** → person who has extra food

We also made login for both.

---

### 2. Provider can add extra food

A provider can add food like:

> Fresh Paneer Wraps  
> 10 portions  
> Provider pickup location
> Available until 8 PM

The food is saved in our system.

---

### 3. Users can see available food

Users can see the food that providers have added.

They can also search for food.

For example:

> Search: Biryani

and the system shows available biryani.

---

### 4. User can reserve food

Suppose there are:

> 10 Paneer Wraps

A user wants **2**.

They reserve 2.

Now:

> 10 → 8 remaining

So other users can only reserve the remaining 8.

---

### 5. User gets a pickup code

After reserving food, the user gets a code like:

> **FR-D3UCGA**

The user can show this code when collecting the food.

---

### 6. Provider can see reservations

The provider can see:

> Who reserved the food  
> How much they reserved  
> Which food they reserved  
> Their pickup code

---

### 7. Provider checks the pickup code

When the user comes to collect the food, the provider enters the code:

> FR-D3UCGA

The system checks that the code is correct and belongs to that provider's food.

If everything is correct:

> **RESERVED → COLLECTED** ✅

---

### So our main FoodRescue flow is working

```text
Provider
   ↓
Adds extra food
   ↓
User
   ↓
Finds food
   ↓
Reserves food
   ↓
Gets pickup code
   ↓
Comes to collect food
   ↓
Provider checks code
   ↓
Food collected ✅
```

This is the **main basic working part of our project**.

Next, we'll add the **Rescue Priority**, which will help decide **which food needs to be rescued first**.
